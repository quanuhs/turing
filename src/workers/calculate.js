self.onmessage = ({ data }) => {
    const chars = data.chars
    let index = data.index
    let stage = data.stage
    let steps = 0
    let reason = 'no-rule'

    while (stage >= 0) {
        const char = chars[index]
        const ruleChar = char == null || char === '' ? ' ' : char
        const rule = data.rules[ruleChar]?.[stage]

        if (!rule) {
            reason = 'no-rule'
            break
        }

        chars[index] = rule.char
        index = (chars.length + index + rule.move) % chars.length
        stage = rule.stage
        steps += 1
    }

    if (stage < 0)
        reason = 'halted'

    self.postMessage({ chars, index, stage, steps, reason })
}
