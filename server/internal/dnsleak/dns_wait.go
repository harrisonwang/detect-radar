package dnsleak

import (
	"context"
	"fmt"
	"time"

	"detect-radar/internal/model"
	"detect-radar/internal/scoring"
)

func waitSignalOrDeadline(ctx context.Context, ch <-chan struct{}, deadline time.Time) (woken bool, timedOut bool, ctxErr error) {
	rem := time.Until(deadline)
	if rem <= 0 {
		return false, true, nil
	}
	timer := time.NewTimer(rem)
	defer timer.Stop()
	select {
	case <-ch:
		return true, false, nil
	case <-timer.C:
		return false, true, nil
	case <-ctx.Done():
		return false, false, ctx.Err()
	}
}

func (s *DNSService) GetLeakResult(ctx context.Context, testID string) (*model.DNSLeakResult, error) {
	result, _, err := s.WaitForLeakResult(ctx, testID, 0, 0, false, "")
	return result, err
}

func clampWaitDurations(waitDur, settleDur time.Duration) (time.Duration, time.Duration) {
	if waitDur < 0 {
		waitDur = 0
	} else if waitDur > maxDNSWaitDur {
		waitDur = maxDNSWaitDur
	}
	if settleDur < 0 {
		settleDur = 0
	} else if settleDur > maxDNSSettleDur {
		settleDur = maxDNSSettleDur
	}
	return waitDur, settleDur
}

func (s *DNSService) waitInitialDNSQuery(ctx context.Context, state *dnsTestState, deadline time.Time) error {
	for {
		state.mu.Lock()
		test := &state.test
		if state.expired || time.Now().After(test.CreatedAt.Add(s.dnsCfg.TTL)) {
			state.mu.Unlock()
			return ErrDNSTestNotFound
		}
		if len(test.DNSQueries) > 0 {
			state.mu.Unlock()
			return nil
		}
		if state.notify == nil {
			state.notify = make(chan struct{})
		}
		ch := state.notify
		state.mu.Unlock()

		woken, timedOut, ctxErr := waitSignalOrDeadline(ctx, ch, deadline)
		if ctxErr != nil {
			return ctxErr
		}
		if timedOut || !woken {
			return nil
		}
	}
}

func (s *DNSService) settleAdditionalDNSQueries(ctx context.Context, state *dnsTestState, overallDeadline time.Time, settleDur time.Duration) error {
	state.mu.Lock()
	test := &state.test
	if state.expired || time.Now().After(test.CreatedAt.Add(s.dnsCfg.TTL)) {
		state.mu.Unlock()
		return ErrDNSTestNotFound
	}
	hasQueries := len(test.DNSQueries) > 0
	lastCount := uniqueResolverCount(test.DNSQueries)
	if state.notify == nil {
		state.notify = make(chan struct{})
	}
	ch := state.notify
	state.mu.Unlock()

	if !hasQueries {
		return nil
	}

	now := time.Now()
	maxSettleDeadline := now.Add(maxDNSSettleCap)
	if overallDeadline.Before(maxSettleDeadline) {
		maxSettleDeadline = overallDeadline
	}
	settleDeadline := now.Add(settleDur)
	if maxSettleDeadline.Before(settleDeadline) {
		settleDeadline = maxSettleDeadline
	}
	for time.Now().Before(settleDeadline) {
		woken, timedOut, ctxErr := waitSignalOrDeadline(ctx, ch, settleDeadline)
		if ctxErr != nil {
			return ctxErr
		}
		if timedOut || !woken {
			return nil
		}
		state.mu.Lock()
		if state.expired || time.Now().After(test.CreatedAt.Add(s.dnsCfg.TTL)) {
			state.mu.Unlock()
			return ErrDNSTestNotFound
		}
		curCount := uniqueResolverCount(test.DNSQueries)
		if state.notify == nil {
			state.notify = make(chan struct{})
		}
		ch = state.notify
		state.mu.Unlock()

		if curCount > lastCount {
			lastCount = curCount
			nextDeadline := time.Now().Add(settleDur)
			if maxSettleDeadline.Before(nextDeadline) {
				settleDeadline = maxSettleDeadline
			} else {
				settleDeadline = nextDeadline
			}
		}
	}
	return nil
}

func (s *DNSService) WaitForLeakResult(ctx context.Context, testID string, waitDur, settleDur time.Duration, includeScan bool, scenario string) (*model.DNSLeakResult, *model.ScanResponse, error) {
	value, ok := s.testCache.Load(testID)
	if !ok {
		return nil, nil, ErrDNSTestNotFound
	}
	state := value.(*dnsTestState)

	waitDur, settleDur = clampWaitDurations(waitDur, settleDur)
	if waitDur > 0 {
		overallDeadline := time.Now().Add(waitDur)
		if err := s.waitInitialDNSQuery(ctx, state, overallDeadline); err != nil {
			return nil, nil, err
		}
		if settleDur > 0 {
			if err := s.settleAdditionalDNSQueries(ctx, state, overallDeadline, settleDur); err != nil {
				return nil, nil, err
			}
		}
	}

	s.hydrateTestGeo(ctx, state)

	state.mu.Lock()
	test := &state.test
	if state.expired || time.Now().After(test.CreatedAt.Add(s.dnsCfg.TTL)) {
		state.mu.Unlock()
		return nil, nil, ErrDNSTestNotFound
	}
	result := s.analyzeLeakage(test)
	var updatedScan *model.ScanResponse
	if len(result.DNSServers) > 0 && (!test.Journaled || len(result.DNSServers) > state.journaledCount) {
		var err error
		updatedScan, err = s.persistObservationLocked(state, result)
		if err != nil {
			state.mu.Unlock()
			return nil, nil, fmt.Errorf("保存 DNS 观测结果失败：%w", err)
		}
	}
	scanID := test.ScanID
	state.mu.Unlock()

	var scanResp *model.ScanResponse
	if includeScan && s.scan != nil && scanID != "" {
		if latest, ok := s.scan.GetWithScenario(scanID, scenario); ok {
			scanResp = latest
		} else if updatedScan != nil {
			scanResp = scoring.RegradeForScenario(updatedScan, scenario)
		}
	}
	return result, scanResp, nil
}

func (s *DNSService) persistObservationLocked(state *dnsTestState, result *model.DNSLeakResult) (*model.ScanResponse, error) {
	test := &state.test
	var (
		updated *model.ScanResponse
		err     error
	)
	if !test.Journaled {
		if s.scan != nil {
			updated, err = s.scan.UpdateDNSObservation(test.ScanInstanceID, test.ScanID, result)
		} else {
			err = s.journal.DNSLeakEvent(test.ScanInstanceID, test.ScanID, result, nil)
		}
		if err != nil {
			return nil, err
		}
		test.Journaled = true
		state.journaledCount = len(result.DNSServers)
		return updated, nil
	}
	if len(result.DNSServers) <= state.journaledCount {
		return nil, nil
	}
	if s.scan != nil {
		updated, err = s.scan.RefreshDNSObservation(test.ScanInstanceID, test.ScanID, result)
	} else {
		err = s.journal.DNSUpdateEvent(test.ScanInstanceID, test.ScanID, result, nil)
	}
	if err != nil {
		return nil, err
	}
	state.journaledCount = len(result.DNSServers)
	return updated, nil
}
