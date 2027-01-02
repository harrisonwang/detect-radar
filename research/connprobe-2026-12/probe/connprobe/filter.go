package connprobe

import (
	"fmt"

	"golang.org/x/net/bpf"
)

type filterStep struct {
	label       string
	instruction bpf.Instruction
	jump        *filterJump
}

type filterJump struct {
	condition  bpf.JumpTest
	value      uint32
	trueLabel  string
	falseLabel string
}

func buildTCPPortFilter(port uint16) ([]bpf.Instruction, error) {
	steps := make([]filterStep, 0, 48)
	labels := make(map[string]int)
	emit := func(label string, instruction bpf.Instruction) {
		if label != "" {
			labels[label] = len(steps)
		}
		steps = append(steps, filterStep{label: label, instruction: instruction})
	}
	jump := func(label string, condition bpf.JumpTest, value uint32, trueLabel, falseLabel string) {
		if label != "" {
			labels[label] = len(steps)
		}
		j := &filterJump{condition: condition, value: value, trueLabel: trueLabel, falseLabel: falseLabel}
		steps = append(steps, filterStep{label: label, instruction: bpf.JumpIf{Cond: condition, Val: value}, jump: j})
	}
	ipv4 := func(label string, offset uint32) {
		emit(label, bpf.LoadAbsolute{Off: offset + 9, Size: 1})
		jump("", bpf.JumpEqual, 6, "", "drop")
		emit("", bpf.LoadAbsolute{Off: offset + 6, Size: 2})
		jump("", bpf.JumpBitsSet, 0x3fff, "drop", "")
		emit("", bpf.LoadMemShift{Off: offset})
		emit("", bpf.LoadIndirect{Off: offset, Size: 2})
		jump("", bpf.JumpEqual, uint32(port), "accept", "")
		emit("", bpf.LoadIndirect{Off: offset + 2, Size: 2})
		jump("", bpf.JumpEqual, uint32(port), "accept", "drop")
	}
	ipv6 := func(label string, offset uint32) {
		emit(label, bpf.LoadAbsolute{Off: offset + 6, Size: 1})
		jump("", bpf.JumpEqual, 6, "", "drop")
		emit("", bpf.LoadAbsolute{Off: offset + 40, Size: 2})
		jump("", bpf.JumpEqual, uint32(port), "accept", "")
		emit("", bpf.LoadAbsolute{Off: offset + 42, Size: 2})
		jump("", bpf.JumpEqual, uint32(port), "accept", "drop")
	}

	emit("start", bpf.LoadAbsolute{Off: 12, Size: 2})
	jump("", bpf.JumpEqual, etherTypeIPv4, "ipv4", "")
	jump("", bpf.JumpEqual, etherTypeIPv6, "ipv6", "")
	jump("", bpf.JumpEqual, 0x8100, "vlan", "")
	jump("", bpf.JumpEqual, 0x88a8, "vlan", "drop")
	ipv4("ipv4", 14)
	ipv6("ipv6", 14)
	emit("vlan", bpf.LoadAbsolute{Off: 16, Size: 2})
	jump("", bpf.JumpEqual, etherTypeIPv4, "vlan4", "")
	jump("", bpf.JumpEqual, etherTypeIPv6, "vlan6", "drop")
	ipv4("vlan4", 18)
	ipv6("vlan6", 18)
	emit("accept", bpf.RetConstant{Val: 0x7fffffff})
	emit("drop", bpf.RetConstant{Val: 0})

	instructions := make([]bpf.Instruction, len(steps))
	for i, step := range steps {
		instruction := step.instruction
		if step.jump != nil {
			trueSkip, err := filterSkip(labels, step.jump.trueLabel, i)
			if err != nil {
				return nil, err
			}
			falseSkip, err := filterSkip(labels, step.jump.falseLabel, i)
			if err != nil {
				return nil, err
			}
			instruction = bpf.JumpIf{Cond: step.jump.condition, Val: step.jump.value, SkipTrue: trueSkip, SkipFalse: falseSkip}
		}
		instructions[i] = instruction
	}
	if _, err := bpf.NewVM(instructions); err != nil {
		return nil, err
	}
	return instructions, nil
}

func filterSkip(labels map[string]int, label string, current int) (uint8, error) {
	if label == "" {
		return 0, nil
	}
	target, ok := labels[label]
	if !ok {
		return 0, fmt.Errorf("unknown filter label %q", label)
	}
	skip := target - current - 1
	if skip < 0 || skip > 255 {
		return 0, fmt.Errorf("invalid filter jump from %d to %d", current, target)
	}
	return uint8(skip), nil
}
