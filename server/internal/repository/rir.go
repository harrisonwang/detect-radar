package repository

import (
	"bytes"
	"database/sql"
	"net"
	"sync/atomic"
)

type RIRIPRecord struct {
	RIR        string
	RegCountry string
}

type RIRASNRecord struct {
	RIR        string
	ASNCountry string
}

type RIRRepository struct {
	db      *sql.DB
	hasData atomic.Bool
}

func NewRIRRepository(db *sql.DB) *RIRRepository {
	return &RIRRepository{db: db}
}

func (r *RIRRepository) HasData() bool {
	if r == nil || r.db == nil {
		return false
	}
	if r.hasData.Load() {
		return true
	}
	var one int
	if err := r.db.QueryRow("SELECT 1 FROM rir_ip_ranges LIMIT 1").Scan(&one); err == nil {
		r.hasData.Store(true)
		return true
	}
	return false
}

func (r *RIRRepository) FindIP(ip net.IP) (*RIRIPRecord, error) {
	if r == nil || r.db == nil || ip == nil {
		return nil, nil
	}
	ipBytes := ipToBytes(ip)
	if ipBytes == nil {
		return nil, nil
	}
	ipVersion := 4
	if ip.To4() == nil {
		ipVersion = 6
	}

	var rec RIRIPRecord
	var ipEnd []byte
	err := r.db.QueryRow(`
		SELECT rir, reg_country, ip_end
		FROM rir_ip_ranges
		WHERE ip_version = ? AND ip_start <= ?
		ORDER BY ip_start DESC
		LIMIT 1
	`, ipVersion, ipBytes).Scan(&rec.RIR, &rec.RegCountry, &ipEnd)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if bytes.Compare(ipEnd, ipBytes) < 0 {
		return nil, nil
	}
	return &rec, nil
}

func (r *RIRRepository) FindASN(asn uint64) (*RIRASNRecord, error) {
	if r == nil || r.db == nil || asn == 0 {
		return nil, nil
	}
	var rec RIRASNRecord
	var asnEnd uint64
	err := r.db.QueryRow(`
		SELECT rir, asn_country, asn_end
		FROM rir_asn_ranges
		WHERE asn_start <= ?
		ORDER BY asn_start DESC
		LIMIT 1
	`, asn).Scan(&rec.RIR, &rec.ASNCountry, &asnEnd)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if asnEnd < asn {
		return nil, nil
	}
	return &rec, nil
}
