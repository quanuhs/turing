self.onmessage = ({ data }) => {
    const chars = [...data.chars]
    let index = data.index
    let stage = data.stage
    let steps = 0
    let reason = "target"
    const targetSteps = data.mode === "seek" ? data.targetSteps : Infinity
    const startedAt = performance.now()
    let lastProgressAt = startedAt

    const runChunk = () => {
        let iterations = 0

        while (stage >= 0 && steps < targetSteps && iterations < 1000) {
            if (performance.now() - startedAt >= data.maxDuration) {
                reason = "timeout"
                break
            }

            const char = chars[index]
            const ruleChar = char == null || char === "" ? " " : char
            const rule = data.rules[ruleChar]?.[stage]
            if (!rule) {
                reason = "no-rule"
                break
            }

            chars[index] = rule.char
            index = (chars.length + index + rule.move) % chars.length
            stage = rule.stage
            steps += 1
            iterations += 1
        }

        if (stage < 0) {
            reason = "halted"
        } else if (steps >= targetSteps) {
            reason = "target"
        }

        if (reason !== "target" || data.mode === "seek" && steps >= targetSteps) {
            self.postMessage({ chars, index, stage, steps, reason })
            return
        }

        const now = performance.now()
        if (now - lastProgressAt >= 100) {
            self.postMessage({ steps, reason: "progress" })
            lastProgressAt = now
        }
        setTimeout(runChunk, 0)
    }

    runChunk()
}
