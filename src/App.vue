<script setup>
    import Line from './components/Line.vue'
    import Rule from './components/Rule.vue'
    import CloseIcon from './components/icons/CloseIcon.vue'
    
    import { ref, reactive, onMounted, watch, defineProps, nextTick } from 'vue'
    
    class RuleClass {
        
        constructor(char, move, stage) {
            this.char = char
            this.move = move
            this.stage = stage
        }


        same(char, move, stage){
            return (this.char == char && this.move == move && this.stage == stage)
        }
        
        toString(){
            let move_text = "!"
            let stage_text = this.stage
            
            if (this.move > 0)
                move_text = ">"
            else
                if (this.move < 0)
                    move_text = "<"

            if (this.stage == -1)
                stage_text = "-"
        
            return `${this.char}${move_text}${stage_text}`
        }

        load(char, move, stage){
            switch(move){
                case ">":
                    this.move = 1
                    break

                case "<":
                    this.move = -1
                    break

                case "!":
                    this.move = 0
            }

            if (stage == "-")
                this.stage = -1
            else
                this.stage = parseInt(stage)
            
            this.char = char
        }
        
    }

    

    const empty_char = " "
    const alphabet_order = ref([empty_char])
    
    var length = ref(0);
    var input_length = ref(length.value);
    var chars = ref([]);
    
    var remember_chars = []
    var alphabet = ref(empty_char);
    var pointer_index = ref(-1);
    var current_index = ref(pointer_index.value)
    var stage_amount = ref(0)
    var rules = ref({})

    
    
    const step_number = ref(0)
    const step_history = ref([])
    var current_stage = ref(0)
    const line = ref(null)
    const estimated_steps = ref(null)
    const estimate_complete = ref(false)
    const navigation_busy = ref(false)
    let simulation_origin = null
    let navigation_worker = null
    let navigation_timeout = null
    let estimate_progress = 0
    const step_history_limit = 20
    const step_batch_size = 20
    const estimate_timeout_ms = 10000


    
    var ask_before_delete = ref(true)
    var follow_current = ref(true)
    var steps_speed = ref(1)
    var auto_step = ref(false)
    var fast_calculation = ref(false)
    var fast_status = ref("")
    var show_settings = ref(false)
    let calculation_worker = null

    var alphabet_input = ref("")
    const dragged_alphabet_row = ref(null)
    const drag_target_row = ref(null)
    var text_rules = ref("")
    var text_rules_error = ref("")
    var text_comments = ref("")
    var table_description = ref("")
    var rules_view = ref("table")
    const rules_table = ref(null)
    let history_save_version = 0


    const sleep = ms => new Promise(r => setTimeout(r, ms));

    function getBasePath() {
        const path = new URL(import.meta.env.BASE_URL, window.location.origin).pathname
        return path.endsWith("/") ? path : `${path}/`
    }

    function getHistoryFromLocation() {
        const pathname = window.location.pathname
        const basePath = getBasePath()
        return pathname.startsWith(basePath)
            ? pathname.slice(basePath.length)
            : pathname.replace(/^\/+/, "")
    }

    function decodeBase64Url(value) {
        const base64 = value.replace(/-/g, "+").replace(/_/g, "/")
        const paddedBase64 = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")
        const binary = atob(paddedBase64)
        return Uint8Array.from(binary, char => char.charCodeAt(0))
    }

    function encodeBase64Url(bytes) {
        const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("")
        return btoa(binary)
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=+$/, "")
    }

    async function transformBytes(bytes, Stream, format) {
        const stream = new Blob([bytes]).stream().pipeThrough(new Stream(format))
        return new Uint8Array(await new Response(stream).arrayBuffer())
    }

    async function decodeHistoryFromLocation() {
        const history = getHistoryFromLocation()
        if (!history)
            return null

        if (history.startsWith("~z")) {
            const compressed = decodeBase64Url(history.slice(2))
            const bytes = await transformBytes(compressed, DecompressionStream, "deflate")
            return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
        }

        if (history.startsWith("~j")) {
            const bytes = decodeBase64Url(history.slice(2))
            return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
        }

        return {
            rules: new TextDecoder("utf-8", { fatal: true }).decode(decodeBase64Url(history)),
            description: "",
            comments: ""
        }
    }

    async function encodeSavedState(state) {
        const bytes = new TextEncoder().encode(JSON.stringify(state))
        if (typeof CompressionStream === "undefined")
            return `~j${encodeBase64Url(bytes)}`

        const compressed = await transformBytes(bytes, CompressionStream, "deflate")
        return `~z${encodeBase64Url(compressed)}`
    }

    watch(length, async (newLength, oldLength) => {
        var result = ref([])
        
        if (pointer_index.value >= length.value){
            pointer_index.value = -1
        }
        
        for (let index = 0; index < length.value; index++) {
            
            if (chars.value[index])
                result.value.push(chars.value[index])
            else
                result.value.push(null)

        }


        chars = result

        
        remember_chars = JSON.parse(JSON.stringify(chars.value));
        
        if (pointer_index.value < 0){
            pointer_index.value = ~~(length.value/2)
        }
        
    })


    watch(pointer_index, async (newValue, oldValue) => {
        current_index.value = newValue
    })

    onMounted(async () => {
        length.value = 100


        
        // Загружаем данные из ссылки
        let savedState = null
        try {
            savedState = await decodeHistoryFromLocation()
        } catch (error) {
            console.error("Не удалось загрузить правила из ссылки.", error)
        }

        if (savedState?.rules) {
            table_description.value = typeof savedState.description === "string" ? savedState.description : ""
            text_comments.value = typeof savedState.comments === "string" ? savedState.comments : ""
            loadHistory(savedState.rules)
            if (typeof savedState.text === "string")
                text_rules.value = savedState.text
            else
                syncTextFromRules()
        }
        else{
            saveAlphabet()
            addStage()
            syncTextFromRules()
        }

        watch(current_index, async (newValue) => {

            if (follow_current.value){
                    await nextTick()
                    line.value.scrollToCurrent(false)
                }
            })

        await nextTick()
        line.value?.scrollToCurrent(false)
        
    })


    function loadHistory(savedRules){
        if (typeof savedRules !== "string") {
            loadStructuredHistory(savedRules)
            return
        }

        const find_chars = /(.)\((.*?)\)/g
        const find_rules = /(~(?![<>!])|(.)(<|>|!)(\d+|-))/g


        const rows = Array.from(savedRules.matchAll(find_chars), match => ({
            char: match[1],
            rules: Array.from(match[2].matchAll(find_rules))
        }))

        if (rows.length === 0)
            return

        alphabet_input.value = rows.map(row => row.char).join("")
        saveAlphabet()

        const maxStages = Math.max(1, ...rows.map(row => row.rules.length))
        while (stage_amount.value < maxStages)
            addStage()

        for (const { char, rules: savedRules } of rows) {
            for (let i = 0; i < savedRules.length; i++) {
                const matched_rule = savedRules[i]
                if (matched_rule[1] === "~") {
                    continue
                }

                let rule_char = matched_rule[2]
                let rule_move = matched_rule[3]
                let rule_stage = matched_rule[4]

                rules.value[char][i] = reactive(new RuleClass(empty_char, 0, -1))
                rules.value[char][i].load(rule_char, rule_move, rule_stage)
            }
        }
        
    }

    function loadStructuredHistory(savedRules) {
        const { stageCount, rows } = savedRules ?? {}
        if (!Number.isSafeInteger(stageCount) || stageCount < 1 || !Array.isArray(rows))
            throw new Error("Сохранённые состояния имеют неверный формат.")

        const parsedRows = rows.map(({ char, rules: savedRowRules }) => {
            if (typeof char !== "string" || Array.from(char).length !== 1
                || !Array.isArray(savedRowRules) || savedRowRules.length !== stageCount) {
                throw new Error("Сохранённая строка правил имеет неверный формат.")
            }

            const parsedRules = savedRowRules.map(rule => {
                if (rule === null)
                    return null

                if (typeof rule?.char !== "string" || Array.from(rule.char).length !== 1
                    || ![-1, 0, 1].includes(rule.move)
                    || !Number.isSafeInteger(rule.stage)
                    || rule.stage < -1 || rule.stage >= stageCount) {
                    throw new Error("Сохранённый переход имеет неверный формат.")
                }

                return reactive(new RuleClass(rule.char, rule.move, rule.stage))
            })

            return { char, rules: parsedRules }
        })

        if (!parsedRows.some(row => row.char === empty_char))
            parsedRows.unshift({ char: empty_char, rules: Array(stageCount).fill(null) })

        for (const char of Object.keys(rules.value))
            delete rules.value[char]

        for (const { char, rules: rowRules } of parsedRows)
            rules.value[char] = rowRules

        stage_amount.value = stageCount
        alphabet_order.value = parsedRows.map(row => row.char)
        alphabet.value = parsedRows.map(row => row.char).join("")
        alphabet_input.value = parsedRows
            .map(row => row.char)
            .filter(char => char !== empty_char)
            .join("")
    }



    function serializeRules() {
        const orderedChars = alphabet_order.value
            .filter(char => rules.value[char] !== undefined)
        const unorderedChars = Object.keys(rules.value)
            .filter(char => !orderedChars.includes(char))

        return {
            stageCount: stage_amount.value,
            rows: [...orderedChars, ...unorderedChars].map(char => ({
                char,
                rules: Array.from({ length: stage_amount.value }, (_, stage) => {
                    const rule = rules.value[char][stage]
                    return rule
                        ? { char: rule.char, move: rule.move, stage: rule.stage }
                        : null
                })
            }))
        }
    }

    async function saveHistory(){
        const version = ++history_save_version
        const savedRules = serializeRules()

        if (stage_amount.value === 1
            && Object.keys(rules.value).length === 1
            && Array.isArray(rules.value[empty_char])
            && rules.value[empty_char].length === 1
            && rules.value[empty_char][0] === null
            && table_description.value === ""
            && text_comments.value === ""
            && text_rules.value === "") {
            window.history.replaceState(null, "", getBasePath())
            return
        }

        const savedState = {
            version: 3,
            rules: savedRules,
            description: table_description.value,
            comments: text_comments.value,
            text: text_rules.value
        }

        try {
            const path = `${getBasePath()}${await encodeSavedState(savedState)}`
            if (version === history_save_version)
                window.history.replaceState(null, "", path)
        } catch (error) {
            console.error("Не удалось сохранить данные в ссылке.", error)
        }
    }

    watch([table_description, text_rules], () => {
        text_comments.value = extractTextComments(text_rules.value)
        saveHistory()
    })

    async function reset(){

        stopFastCalculation()
        stopNavigation()
        fast_status.value = ""

        if (step_number.value > 0){
            chars.value = remember_chars
        }
        
        step_number.value = 0
        current_index.value = pointer_index.value
        current_stage.value = 0
        auto_step.value = false
        step_history.value = []
        simulation_origin = null
        estimated_steps.value = null
        estimate_complete.value = false
    
    }


    async function addStage(){
        const newStage = stage_amount.value
        stage_amount.value += 1
        
        for (let char in rules.value){
            setupRule(char, newStage)
        }
        
    }

    async function removeStage(stage){
        if (stage_amount.value <= 1 || stage < 0 || stage >= stage_amount.value)
            return

        if (ask_before_delete.value)
            if (!confirm(`Вы точно хотите удалить состояние Q${stage+1}?`))
                return
        
        for (let rule in rules.value){
            for (let _stage in rules.value[rule]){
                const currentRule = rules.value[rule][_stage]
                if (!currentRule)
                    continue

                if (currentRule.stage > stage)
                    currentRule.stage -= 1
                else if (currentRule.stage == stage)
                    currentRule.stage = -1
            }
            rules.value[rule].splice(stage, 1);
        }

        stage_amount.value -= 1
        if (current_stage.value > stage)
            current_stage.value -= 1
        else if (current_stage.value === stage)
            current_stage.value = 0
    }


    async function addChar(){
        for (let char of alphabet.value){
            if (rules.value[char] == null){
                rules.value[char] = []
                
                for (let stage = 0; stage < stage_amount.value; stage++){
                    setupRule(char, stage)
                }
            }
            
        }
    }


    watch(rules.value, () => {
        saveHistory()
    })

    function setupRule(char, stage) {
        rules.value[char][stage] = null
        
    }

    async function saveAlphabet(){
        
        let oldArray = Array.from(alphabet_input.value)
        let newArray = Array.from(alphabet.value)
        
        let to_add = oldArray.filter(x => !newArray.includes(x));
        let to_remove = newArray.filter(x => !oldArray.includes(x));

        let _temp = new Set(Array.from(alphabet.value + to_add.join("")))
        
        for (let r_char of to_remove){
            if (r_char == empty_char)
                continue
            
            for (let i = 0; i < length.value; i++){
                if (chars.value[i] == r_char)
                    chars.value[i] = null
            }

            for (const rowRules of Object.values(rules.value)){
                for (const rule of rowRules){
                    if (rule?.char === r_char)
                        rule.char = empty_char
                }
            }

            delete rules.value[r_char]
            _temp.delete(r_char)
        }
        
        alphabet.value = Array.from(_temp).join("")
        alphabet_order.value = Array.from(_temp)
        alphabet_input.value = alphabet.value
        alphabet_input.value = alphabet_input.value.replace(empty_char, "")

        
        addChar()

        if (to_remove.some(char => char !== empty_char))
            syncTextFromRules()
    }

    function startAlphabetRowDrag(event, char) {
        if (char === empty_char)
            return

        dragged_alphabet_row.value = char
        event.dataTransfer.effectAllowed = "move"
        event.dataTransfer.setData("text/plain", char)
    }

    function dropAlphabetRow(targetChar) {
        const draggedChar = dragged_alphabet_row.value
        const fromIndex = alphabet_order.value.indexOf(draggedChar)
        const targetIndex = alphabet_order.value.indexOf(targetChar)
        if (fromIndex <= 0 || targetIndex <= 0 || fromIndex === targetIndex)
            return

        const reordered = [...alphabet_order.value]
        reordered.splice(fromIndex, 1)
        reordered.splice(targetIndex, 0, draggedChar)
        alphabet_order.value = reordered
        alphabet.value = reordered.join("")
        alphabet_input.value = reordered.filter(symbol => symbol !== empty_char).join("")
        saveHistory()
    }


    async function makeStep(){
        if (auto_step.value == false || current_stage.value < 0)
            return
        
        step()
        if (current_stage.value < 0) {
            auto_step.value = false
            return
        }
        setTimeout(makeStep, 1000/steps_speed.value)
    }

    function stopFastCalculation() {
        calculation_worker?.terminate()
        calculation_worker = null
        fast_calculation.value = false
    }

    function snapshotRules() {
        return Object.fromEntries(Object.entries(rules.value).map(([char, charRules]) => [
            char,
            charRules.map(rule => rule ? { char: rule.char, move: rule.move, stage: rule.stage } : null)
        ]))
    }

    function captureSimulationOrigin() {
        const originChars = [...chars.value]
        remember_chars = [...originChars]
        simulation_origin = {
            chars: originChars,
            index: current_index.value,
            stage: current_stage.value,
            rules: snapshotRules()
        }
    }

    function stopNavigation() {
        clearTimeout(navigation_timeout)
        navigation_timeout = null
        navigation_worker?.terminate()
        navigation_worker = null
        navigation_busy.value = false
    }

    function runNavigation(mode, targetSteps = null) {
        if (navigation_worker)
            stopNavigation()
        if (!simulation_origin)
            captureSimulationOrigin()

        navigation_busy.value = true
        fast_status.value = mode === "estimate"
            ? "Оцениваю количество шагов..."
            : `Перехожу к шагу ${targetSteps}...`

        const worker = new Worker(new URL('./workers/navigate.js', import.meta.url), { type: 'module' })
        navigation_worker = worker
        estimate_progress = 0

        const finish = (data) => {
            if (navigation_worker !== worker)
                return

            stopNavigation()
            if (mode === "estimate") {
                estimated_steps.value = data.steps
                estimate_complete.value = data.reason !== "timeout"
                fast_status.value = data.reason === "timeout"
                    ? `Оценка остановлена через 10 секунд; выполнено не менее ${data.steps} шагов.`
                    : `Оценено шагов: ${data.steps}.`
                return
            }

            if (data.reason === "timeout") {
                fast_status.value = "Переход остановлен: расчет занял больше 10 секунд."
                return
            }

            chars.value = data.chars
            current_index.value = data.index
            current_stage.value = data.stage
            step_number.value = data.steps
            step_history.value = []
            fast_status.value = data.reason === "target"
                ? `Показан шаг ${data.steps}.`
                : `Показан последний доступный шаг: ${data.steps}.`
        }

        worker.onmessage = ({ data }) => {
            if (data.reason === "progress") {
                estimate_progress = data.steps
                return
            }
            finish(data)
        }
        worker.onerror = (error) => {
            console.error("Ошибка перехода по шагам.", error)
            if (navigation_worker === worker) {
                stopNavigation()
                fast_status.value = "Ошибка перехода по шагам."
            }
        }
        navigation_timeout = setTimeout(() => {
            if (navigation_worker !== worker)
                return
            worker.terminate()
            navigation_worker = null
            navigation_busy.value = false
            fast_status.value = mode === "estimate"
                ? `Оценка остановлена через 10 секунд; выполнено не менее ${estimate_progress} шагов.`
                : "Переход остановлен: расчет занял больше 10 секунд."
            if (mode === "estimate") {
                estimated_steps.value = estimate_progress
                estimate_complete.value = false
            }
        }, estimate_timeout_ms)
        worker.postMessage({
            mode,
            targetSteps,
            maxDuration: estimate_timeout_ms,
            ...simulation_origin
        })
    }

    function estimateSteps() {
        if (fast_calculation.value || navigation_busy.value)
            return
        auto_step.value = false
        estimated_steps.value = null
        estimate_complete.value = false
        runNavigation("estimate")
    }

    function seekToStep(target) {
        const targetStep = Math.max(0, Math.floor(Number(target) || 0))
        if (navigation_busy.value || fast_calculation.value)
            return
        auto_step.value = false
        if (!simulation_origin)
            captureSimulationOrigin()
        if (targetStep === step_number.value)
            return
        runNavigation("seek", targetStep)
    }

    function moveByBatch(direction) {
        if (navigation_busy.value || fast_calculation.value)
            return

        auto_step.value = false
        if (direction > 0) {
            for (let i = 0; i < step_batch_size && current_stage.value >= 0; i++) {
                const previousStep = step_number.value
                step()
                if (step_number.value === previousStep)
                    break
            }
            return
        }

        const stepsToMove = Math.min(step_batch_size, step_number.value)
        if (step_history.value.length >= stepsToMove) {
            for (let i = 0; i < stepsToMove; i++)
                stepBack()
        } else {
            seekToStep(step_number.value - step_batch_size)
        }
    }

    function calculateFast() {
        if (fast_calculation.value) {
            stopFastCalculation()
            fast_status.value = "Вычисление остановлено; промежуточный результат не сохранён."
            return
        }

        if (current_stage.value < 0 || navigation_busy.value)
            return

        auto_step.value = false
        fast_status.value = "Вычисление..."
        if (step_number.value === 0 && !simulation_origin)
            captureSimulationOrigin()
        step_history.value = []
        fast_calculation.value = true

        calculation_worker = new Worker(new URL('./workers/calculate.js', import.meta.url), { type: 'module' })
        calculation_worker.onmessage = ({ data }) => {
            chars.value = data.chars
            current_index.value = data.index
            current_stage.value = data.stage
            step_number.value += data.steps
            stopFastCalculation()
            fast_status.value = data.reason === 'halted'
                ? "Алгоритм завершён."
                : "Нет правила для текущего символа."
        }
        calculation_worker.onerror = (error) => {
            console.error('Ошибка быстрого вычисления.', error)
            stopFastCalculation()
            fast_status.value = "Ошибка быстрого вычисления."
        }
        calculation_worker.postMessage({
            chars: [...chars.value],
            index: current_index.value,
            stage: current_stage.value,
            rules: snapshotRules()
        })
    }


    async function setCarret(){
        let _text = `число от 0 до ${length.value-1}`
        let carret_index = prompt(`Введите индекс, на который установить каретку (${_text})`)
        
        if (carret_index == null){
            return
        }

        if (0 <= carret_index && carret_index <= length.value-1)
            if (/^[0-9]\d*$/.test(carret_index)){
                
                pointer_index.value = parseInt(carret_index)
                return
            }
        
        alert("Укажите целый индекс в диапазоне от 0 до " + (length.value - 1) + ".")
    }

    async function setAlphabet(){
        let _text = `Введите или измените алфавит`
        let new_alphabet = prompt(`${_text}`, alphabet_input.value)
        
        if (new_alphabet == null){
            return
        }

        alphabet_input.value = new_alphabet
        saveAlphabet()
    }

    async function setLength(){
        let _text = `Укажите желаемую длину ленты`
        let new_length = prompt(`${_text}`)
        
        if (new_length == null){
            return
        }

        if (0 < new_length)
            if (/^[1-9]\d*$/.test(new_length)){
                
                length.value = new_length
                return
            }
        
        alert("Укажите положительное число.")
    }

    function addAlphabetCharacter(event) {
        if (event?.isComposing)
            return

        const input = event?.target
        const char = input?.value ?? ""
        if (!char)
            return

        if (Array.from(char).length !== 1 || char.trim() === "") {
            input.value = ""
            alert("Введите один непустой символ.")
            return
        }

        if (alphabet.value.includes(char)) {
            input.value = ""
            alert("Этот символ уже есть в алфавите.")
            return
        }

        alphabet_input.value += char
        saveAlphabet()
        input.value = ""
    }

    function removeAlphabetCharacter(char) {
        alphabet_input.value = Array.from(alphabet_input.value)
            .filter(symbol => symbol !== char)
            .join("")
        saveAlphabet()
    }

    function scrollRulesTable(direction) {
        if (!rules_table.value)
            return

        const symbolColumn = rules_table.value.querySelector("thead th:first-child")
        const symbolColumnWidth = symbolColumn?.getBoundingClientRect().width ?? 0
        rules_table.value.scrollBy({
            left: direction * Math.max(1, rules_table.value.clientWidth - symbolColumnWidth),
            behavior: "smooth"
        })
    }

    function symbolToText(char) {
        return char === empty_char ? "_" : char
    }

    function extractTextComments(text) {
        return text.split(/\r?\n/)
            .flatMap(line => {
                const commentIndex = line.indexOf("#")
                return commentIndex < 0 ? [] : [line.slice(commentIndex).trimEnd()]
            })
            .join("\n")
    }

    function syncTextFromRules() {
        const comments = extractTextComments(text_rules.value) || text_comments.value
        text_comments.value = comments
        const generatedRules = alphabet_order.value
            .flatMap(char => (rules.value[char] ?? []).flatMap((rule, index) => {
                if (!rule)
                    return []

                const move = rule.move < 0 ? "L" : rule.move > 0 ? "R" : "S"
                const nextStage = rule.stage < 0 ? "Q0" : `Q${rule.stage + 1}`
                return [`Q${index + 1} ${symbolToText(char)}: ${symbolToText(rule.char)} ${move} ${nextStage}`]
            }))
            .join("\n")
        text_rules.value = [generatedRules, comments].filter(Boolean).join("\n")
        text_rules_error.value = ""
    }

    function convertTextToTable() {
        const transitions = []
        const symbols = new Set([empty_char, ...alphabet.value])
        const stateTransitions = new Set()
        let currentStage = null
        let maxStage = 1

        for (const [index, rawLine] of text_rules.value.split(/\r?\n/).entries()) {
            let line = rawLine.split("#", 1)[0].trim()
            if (!line)
                continue

            const stateMatch = line.match(/^Q(\d+)(?:\s*:\s*|\s+|$)(.*)$/i)
            if (stateMatch) {
                currentStage = Number(stateMatch[1])
                line = stateMatch[2].trim()
                if (!Number.isSafeInteger(currentStage) || currentStage < 1) {
                    text_rules_error.value = `Строка ${index + 1}: укажите положительный номер состояния.`
                    return
                }
                maxStage = Math.max(maxStage, currentStage)
                if (!line)
                    continue
            }

            if (currentStage === null) {
                text_rules_error.value = `Строка ${index + 1}: укажите состояние, например «Q1:».`
                return
            }

            const legacyMatch = line.match(/^(\S+)\s*:\s*(\S+)\s+([LSR])\s+(Q\d+|СТОП|STOP|-)$/i)
            const tokens = line.split(/\s+/)
            let readToken
            let writeToken
            let moveToken = "S"
            let destination

            if (legacyMatch) {
                [, readToken, writeToken, moveToken, destination] = legacyMatch
            } else if (tokens.length === 3 || tokens.length === 4) {
                [readToken, destination, writeToken] = tokens
                if (tokens.length === 4)
                    moveToken = tokens[3]
            } else {
                text_rules_error.value = `Строка ${index + 1}: ожидается «Q1 _ Q2 b»; движение L, R или S можно добавить в конце.`
                return
            }

            const sourceStage = currentStage
            const readChar = readToken === "_" || readToken === "␣" ? empty_char : readToken
            const writeChar = writeToken === "_" || writeToken === "␣" ? empty_char : writeToken
            const normalizedDestination = destination.toUpperCase()
            const destinationMatch = normalizedDestination.match(/^Q(\d+)$/)
            const nextStage = ["СТОП", "STOP", "HALT", "-"].includes(normalizedDestination)
                ? -1
                : destinationMatch
                    ? Number(destinationMatch[1]) === 0 ? -1 : Number(destinationMatch[1])
                    : NaN
            const normalizedMove = moveToken.toUpperCase()

            if (Array.from(readChar).length !== 1 || Array.from(writeChar).length !== 1
                || !Number.isSafeInteger(nextStage) || (nextStage !== -1 && nextStage < 1)
                || !["L", "R", "S"].includes(normalizedMove)) {
                text_rules_error.value = `Строка ${index + 1}: укажите символы по одному знаку, состояние назначения и движение L, R или S.`
                return
            }

            const transitionKey = `${sourceStage}:${readChar}`
            if (stateTransitions.has(transitionKey)) {
                text_rules_error.value = `Строка ${index + 1}: для символа ${symbolToText(readChar)} уже задано правило состояния Q${sourceStage}.`
                return
            }

            stateTransitions.add(transitionKey)
            symbols.add(readChar)
            symbols.add(writeChar)
            maxStage = Math.max(maxStage, sourceStage, nextStage)
            transitions.push({
                sourceStage,
                readChar,
                writeChar,
                move: normalizedMove === "L" ? -1 : normalizedMove === "R" ? 1 : 0,
                nextStage: nextStage < 0 ? -1 : nextStage - 1
            })
        }

        text_comments.value = extractTextComments(text_rules.value)
        const orderedSymbols = Array.from(symbols)
        alphabet.value = orderedSymbols.join("")
        alphabet_input.value = orderedSymbols.filter(char => char !== empty_char).join("")
        stage_amount.value = maxStage
        alphabet_order.value = orderedSymbols
        for (const char of Object.keys(rules.value))
            delete rules.value[char]

        for (const char of orderedSymbols) {
            rules.value[char] = Array.from({ length: maxStage }, () => null)
        }

        for (const transition of transitions) {
            rules.value[transition.readChar][transition.sourceStage - 1] = reactive(new RuleClass(
                transition.writeChar,
                transition.move,
                transition.nextStage
            ))
        }

        text_rules_error.value = ""
        return true
    }

    function showTextRules() {
        if (rules_view.value === "text")
            return

        syncTextFromRules()
        rules_view.value = "text"
    }

    function showRuleTable() {
        if (rules_view.value === "table")
            return

        if (convertTextToTable())
            rules_view.value = "table"
    }

    function activateRule(char, stage) {
        rules.value[char][stage] = reactive(new RuleClass(empty_char, 0, -1))
    }

    function clearRule(char, stage) {
        rules.value[char][stage] = null
    }

    function clearEverything() {
        if (!window.confirm("Вы точно хотите очистить всё?"))
            return

        stopFastCalculation()
        stopNavigation()
        fast_status.value = ""
        auto_step.value = false
        step_number.value = 0
        step_history.value = []
        simulation_origin = null
        estimated_steps.value = null
        estimate_complete.value = false
        chars.value = Array.from({ length: length.value }, () => null)
        remember_chars = JSON.parse(JSON.stringify(chars.value))
        pointer_index.value = Math.floor(length.value / 2)
        current_index.value = pointer_index.value
        current_stage.value = 0
        alphabet.value = empty_char
        alphabet_order.value = [empty_char]
        alphabet_input.value = ""
        stage_amount.value = 1

        for (const char of Object.keys(rules.value))
            delete rules.value[char]

        rules.value[empty_char] = [null]
        text_rules.value = ""
        table_description.value = ""
        text_comments.value = ""
        syncTextFromRules()
        saveHistory()
    }




    function isSelectedRule(char, stage) {
        if (current_stage.value < 0 || current_stage.value !== stage)
            return false

        const currentChar = chars.value[current_index.value]
        const currentRuleChar = currentChar == null || currentChar === "" ? empty_char : currentChar
        return char === currentRuleChar
    }

    function get_char_rules(char) {
        let char_rules = undefined
    
        if (char === '' || char === null || char === empty_char) {
            char_rules = rules.value[empty_char]
        } else {
    
            char_rules = rules.value[char]
        }

        return char_rules
    }


    
    async function step() {
        
        if (navigation_busy.value || fast_calculation.value || current_stage.value < 0)
            return

        if (step_number.value === 0 && !simulation_origin)
            captureSimulationOrigin()

        let char = chars.value[current_index.value]
    
        let char_rules = get_char_rules(char)
        
        if (char_rules === undefined)
            return 1

        
        let rule = char_rules[current_stage.value]

        if (!rule)
            return 2

        step_history.value.push({
            chars: [...chars.value],
            index: current_index.value,
            stage: current_stage.value,
            step_number: step_number.value
        })
        if (step_history.value.length > step_history_limit)
            step_history.value.shift()
        
        chars.value[current_index.value] = rule.char
        current_index.value += rule.move
        current_index.value = (chars.value.length + current_index.value) % chars.value.length
        current_stage.value = rule.stage

    
        step_number.value += 1

        
        
        return chars.value

    }

    function stepBack() {
        if (navigation_busy.value || fast_calculation.value)
            return

        const previous = step_history.value.pop()
        if (!previous) {
            if (step_number.value > 0)
                seekToStep(step_number.value - 1)
            return
        }

        auto_step.value = false
        chars.value = previous.chars
        current_index.value = previous.index
        current_stage.value = previous.stage
        step_number.value = previous.step_number
    }

    
</script>

<template>


  <main>
          <Line :chars="chars" :current="current_index" :allowed_chars="alphabet" ref="line" @changePosition="(index) => pointer_index = index"/>
      
    <div>
        <!-- Начало меню управления -->
        <div class="head-menu">
                <label>Длина ленты: {{length}}</label>
                <button type="button" class="carret-position" @click="line.scrollToCurrent()">Позиция каретки: {{current_index}}</button>
                <label>Текущее состояние: <span :style="current_stage < 0 ? 'color: red' : 'color: orange'">{{current_stage < 0 ? "Q0" : `Q${current_stage + 1}`}}</span></label>
                <button @click="reset()" :style= "[current_stage < 0 ? 'color: red' : '']">Сбросить</button>
                <span v-if="fast_status" role="status">{{fast_status}}</span>
        </div>
    
        <div class="">

            <div class="button-group">

                
                <button :disabled="current_stage < 0 || fast_calculation || navigation_busy" @click="step()">Шаг</button>
                <button type="button" :disabled="step_number <= 0 || fast_calculation || navigation_busy" @click="stepBack()">Шаг назад</button>
                <button v-if="auto_step" :disabled="current_stage < 0 || fast_calculation || navigation_busy" @click="auto_step = false;">Остановить шаг</button>
                <button v-else :disabled="current_stage < 0 || fast_calculation || navigation_busy" @click="auto_step = true; makeStep();">Автоматический шаг</button>
                <button type="button" :disabled="navigation_busy || current_stage < 0 && !fast_calculation" @click="calculateFast()">{{ fast_calculation ? "Остановить вычисление" : "Вычислить быстро" }}</button>
                <button type="button" :aria-pressed="follow_current" @click="follow_current = !follow_current">Следить за кареткой: {{ follow_current ? "ВКЛ" : "ВЫКЛ" }}</button>
            </div>

            <div class="step-navigation" aria-label="Просмотр шагов">
                <div class="button-group">
                    <button
                        type="button"
                        :disabled="step_number <= 0 || navigation_busy || fast_calculation"
                        @click="moveByBatch(-1)"
                    >−{{step_batch_size}} шагов</button>
                    <button
                        type="button"
                        :disabled="navigation_busy || fast_calculation || estimate_complete && step_number >= estimated_steps"
                        @click="moveByBatch(1)"
                    >+{{step_batch_size}} шагов</button>
                    <button
                        type="button"
                        :disabled="navigation_busy || fast_calculation"
                        @click="estimateSteps()"
                    >Оценить шаги</button>
                </div>
                <label class="step-slider-label" for="step-slider">
                    Шаг {{step_number}}
                    <template v-if="estimated_steps !== null">
                        / {{estimate_complete ? "" : "≥ "}}{{estimated_steps}}
                    </template>
                </label>
                <input
                    id="step-slider"
                    class="step-slider"
                    type="range"
                    min="0"
                    :max="Math.max(estimated_steps ?? 0, step_number)"
                    :value="step_number"
                    :disabled="estimated_steps === null || navigation_busy || fast_calculation"
                    @change="seekToStep($event.target.value)"
                >
            </div>

            <button
                type="button"
                class="settings-toggle"
                :aria-expanded="show_settings"
                @click="show_settings = !show_settings"
            >{{ show_settings ? "Скрыть настройки" : "Показать настройки" }}</button>

            <section v-if="show_settings" class="settings-panel" aria-label="Настройки приложения">
                <div class="settings-options">
                    <div class="checkline">
                        <label for="ask_remove">Подтверждать удаление состояния</label>
                        <input type="checkbox" id="ask_remove" v-model="ask_before_delete">
                    </div>
                    <div class="slider">
                        <label for="steps_speed">Скорость автоматического шага</label>
                        <div class="oneline">
                            <input id="steps_speed" type="range" min="1" max="20" step="1" v-model="steps_speed">
                            <label>{{steps_speed}} шаг/с</label>
                        </div>
                    </div>
                </div>
                <div class="button-group">
                    <button @click="setLength()">Изменить длину ленты</button>
                    <button @click="setCarret()">Установить каретку</button>
                    <button @click="setAlphabet()">Управлять алфавитом</button>
                    <button @click="line.scrollToCurrent()">Выбрать каретку</button>
                    <button @click="clearEverything()">Очистить всё</button>
                </div>
            </section>

        </div>

        <!-- Конец меню управления -->
    </div>

<section class="rules-editor" aria-label="Правила машины Тьюринга">
    <div class="rules-view-toggle" role="group" aria-label="Вид правил">
        <button
            type="button"
            :aria-pressed="rules_view === 'text'"
            @click="showTextRules()"
        >ТЕКСТ</button>
        <button
            type="button"
            :aria-pressed="rules_view === 'table'"
            @click="showRuleTable()"
        >ТАБЛИЦА</button>
    </div>

    <div v-if="rules_view === 'text'" class="text-rules" aria-labelledby="text-rules-heading">
        <h2 id="text-rules-heading">Правила текстом</h2>
        <p>Один переход на строку: <code>Q1 _ Q2 b</code> (без движения) или добавьте направление, например <code>Q1 _ Q2 b R</code>. Можно сгруппировать переходы после заголовка <code>Q1:</code>. Направления: L — влево, S — без движения, R — вправо. Для пустого символа используйте _ или ␣; для остановки — Q0. Текст после # — комментарий.</p>
        <textarea v-model="text_rules" aria-label="Правила машины Тьюринга в текстовом виде" spellcheck="false"></textarea>
        <p v-if="text_rules_error" class="text-rules-error" role="alert">{{text_rules_error}}</p>
    </div>

    <div v-else class="table-view">
        <label class="table-description-label" for="table-description">Описание</label>
        <textarea
            id="table-description"
            v-model="table_description"
            class="table-description"
            rows="2"
            aria-label="Описание машины Тьюринга"
            placeholder="Добавьте описание или заметку"
        ></textarea>
        <div class="table-toolbar">
            <button type="button" class="mobile-table-navigation" aria-label="Предыдущее состояние" @click="scrollRulesTable(-1)">←</button>
            <button type="button" class="toolbar-add-stage" @click.prevent="addStage()">Добавить состояние</button>
            <button type="button" class="mobile-table-navigation" aria-label="Следующее состояние" @click="scrollRulesTable(1)">→</button>
        </div>
        <p class="mobile-table-hint">Проведите по таблице влево или вправо, чтобы перейти к другим состояниям.</p>
        <div ref="rules_table" role="region" aria-labelledby="caption" tabindex="0" class="table-rules">
        <table>
            <caption id="caption">Правила</caption>
            <thead>
                <tr>
                    <th style="height: 100%;"></th>
                    <th v-for="index in stage_amount" :key="index">
                        Q{{index}}
                        <a @click.prevent="removeStage(index-1)" v-if="index > 1" class="stage-delete"><CloseIcon/></a>
                    </th>
                </tr>
            </thead>
            <tbody>
                <tr
                    v-for="char in alphabet_order"
                    :key="char"
                    :draggable="char !== empty_char"
                    :class="{
                        'draggable-alphabet-row': char !== empty_char,
                        'dragging-alphabet-row': dragged_alphabet_row === char,
                        'drag-target-alphabet-row': drag_target_row === char
                    }"
                    @dragstart="startAlphabetRowDrag($event, char)"
                    @dragover.prevent="drag_target_row = char === empty_char ? null : char"
                    @drop.prevent="dropAlphabetRow(char)"
                    @dragend="dragged_alphabet_row = null; drag_target_row = null"
                >
                    <th>
                        {{symbolToText(char)}}
                        <button
                            v-if="char !== empty_char"
                            type="button"
                            class="remove-alphabet-button"
                            :aria-label="`Удалить символ ${symbolToText(char)} из алфавита`"
                            @click="removeAlphabetCharacter(char)"
                        >×</button>
                    </th>
                    <td
                        v-for="(rule, stage) in rules[char]"
                        :key="stage"
                        :class="{'selected-rule': isSelectedRule(char, stage)}"
                    >
                        <button
                            v-if="!rule"
                            type="button"
                            class="empty-rule"
                            @click="activateRule(char, stage)"
                        >ПУСТО</button>
                        <div v-else class="rule-cell">
                            <Rule :allowed_chars="alphabet" :rule="rule" :stages="stage_amount"></Rule>
                            <button
                                type="button"
                                class="clear-rule-button"
                                :aria-label="`Очистить правило для ${symbolToText(char)}, Q${stage + 1}`"
                                @click="clearRule(char, stage)"
                            >×</button>
                        </div>
                    </td>
                </tr>
                <tr class="add-alphabet-row">
                    <th>
                        <input
                            type="text"
                            maxlength="2"
                            placeholder="+"
                            aria-label="Введите символ алфавита; он добавится автоматически"
                            @input="addAlphabetCharacter($event)"
                            @compositionend="addAlphabetCharacter($event)"
                        >
                    </th>
                    <td :colspan="stage_amount"></td>
                </tr>
            </tbody>
        </table>
        </div>
    </div>
</section>
      
  
  </main>
</template>

<style scoped>

      .button-group{
        display: flex;
        flex-wrap: wrap;
        align-items: stretch;
        justify-content: space-evenly;
        gap: 5px;
        margin-top: 5px;
        margin-bottom: 5px;
    }
    
    .button-group > *{
        flex: 1;
        height: 60px;
        min-width: 120px;
        text-align: center;
    }

    .button-group > button{
        border: 1px solid var(--color-border);
    }

    .button-group > button:disabled{
        cursor: not-allowed;
        opacity: 0.55;
    }

    .button-group > button:disabled:hover{
        background-color: transparent;
        color: var(--color-text);
    }

    .step-navigation{
        border: 2px solid white;
        margin: 5px 0;
        padding: 5px;
    }

    .step-navigation .button-group{
        margin: 0;
    }

    .step-slider-label{
        display: block;
        margin-top: 5px;
        text-align: center;
    }

    .step-slider{
        display: block;
        width: 100%;
    }

    .slider{
        flex: 2;
        border: 2px solid white;
        padding: 5px;
        min-width: 170px;
    }

    .slider > label{
        display: block;
        width: 100%;
    }
    
    .slider > div {
        display: flex;
        gap: 5px;
        
    }

    .slider > div > input{
        width: 100%
    }

    .slider > div > label{
        width: 20px;
    }


    .head-menu{
        display: flex;
        justify-content: space-evenly;
        align-items: center;
        font-size: 17px;
        flex-wrap: wrap;
        min-height: 60px;
        border: 2px solid white;
        padding: 10px;
        gap: 5px;
    }

    .head-menu > button{
        flex: 0 1 120px;
        height: 60px;
        max-width: 120px;
        text-align: center;
    }

    .head-menu > .carret-position{
        flex: 0 1 auto;
        max-width: none;
    }

    

    input {
        accent-color: orange;
    }
    
    .alphabet-input{
        letter-spacing: 5px;
        }



    button{
        border: 0px solid orange;
        background-color: transparent;
        color: var(--color-text);
        text-align: center;
        text-decoration: none;
        font-size: 15px;
        font-weight: 600;
        border-radius: 2px;
        cursor: pointer;
        transition: 0.35s;

         &:hover{
            background-color: orange;
            transition: 0.35s;
            color: black;
        }
        
    }
    
    
    .selected-rule{
        padding: 0;
        border: 4px solid orange;
        box-sizing: border-box;

    }


    .stage-delete{
        position: absolute;
        right: 0;
        top: 0;
        height: 60%;
        aspect-ratio: 1/1;
        color: red;
        font-size: 25px;
        display: flex;
        justify-content: center;
        align-items: center;

        &:hover{
            background-color: var(--color-background-mute);
        }
    }

    .remove-alphabet-button{
        position: absolute;
        top: 0;
        right: 0;
        width: 20px;
        height: 20px;
        padding: 0;
        border: 0;
        background: transparent;
        color: #ff7777;
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
    }

    .draggable-alphabet-row{
        cursor: grab;
    }

    .dragging-alphabet-row{
        opacity: 0.45;
    }

    .drag-target-alphabet-row > th{
        box-shadow: inset 0 2px orange;
    }

    .draggable-alphabet-row:active{
        cursor: grabbing;
    }

    a{
        cursor: pointer;
    }

    input{
        height: 30px;
    }

    
    
    table {
      font-size: 125%;
      white-space: nowrap;
      margin: 0;
      border: none;
      border-collapse: separate;
      border-spacing: 0;
      table-layout: fixed;
      border: 1px solid black;
    }
    table td,
    table th {
      border: 1px solid black;
      padding: 0.5rem 1rem;
        font-weight: 600;
    }
    
    table thead th {
      padding: 3px;
      position: sticky;
      top: 0;
      z-index: 1;
      min-width: 100px;
      max-width: 180px;
      height: 50px;
      background-color: var(--color-background);
    }
    
    table td {
      padding: 4px 5px;
      text-align: center;
    }
    
    table tbody th {
      
      text-align: center;
      position: relative;
      background-color: var(--color-background)
    }
    
    table thead th:first-child {
      position: sticky;
      left: 0;
      z-index: 2;
      padding: 12px;
      background-color: var(--color-background)
    }
    
    table tbody th {
      position: sticky;
      left: 0;
      z-index: 1;
      min-height: 60px;
      height: 60px;
      background-color: var(--color-background)
    }
    caption {
      text-align: left;
      padding: 0.25rem;
      position: sticky;
      left: 0;
    }
    
    [role="region"][aria-labelledby][tabindex] {
      width: 100%;
      max-height: 98vh;
      overflow: auto;
    }
    [role="region"][aria-labelledby][tabindex]:focus {
      /* box-shadow: 0 0 0.5em rgba(0, 0, 0, 0.5); */
      outline: 0;
    }

    .table-rules{
        padding-bottom: 10px;
        margin-bottom: 70px;
        scroll-behavior: smooth;
        overscroll-behavior-x: contain;
        -webkit-overflow-scrolling: touch;
    }

    .table-toolbar{
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 8px 0;
    }

    .table-description-label{
        display: block;
        margin-top: 8px;
    }

    .table-description{
        display: block;
        width: 100%;
        min-height: 48px;
        margin: 4px 0 8px;
        padding: 8px;
        resize: vertical;
        font: inherit;
    }

    .toolbar-add-stage{
        min-height: 42px;
        flex: 1;
        border: 1px solid var(--color-border);
    }

    .mobile-table-navigation,
    .mobile-table-hint{
        display: none;
    }

    .settings-toggle{
        width: 100%;
        min-height: 44px;
        margin: 8px 0;
        border: 1px solid var(--color-border);
        background-color: var(--color-background-soft);
    }

    .settings-panel{
        padding: 10px;
        margin: 8px 0;
        border: 1px solid var(--color-border);
        border-radius: 4px;
    }

    .settings-options{
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-evenly;
        gap: 12px;
        margin-bottom: 8px;
    }

    .add-alphabet-row input{
        width: 100%;
        min-width: 42px;
        height: 42px;
        border: 1px dashed var(--color-border);
        background: transparent;
        color: var(--color-text);
        text-align: center;
        font-size: 20px;
    }

    @media (max-width: 600px){
        .mobile-table-navigation{
            display: block;
            flex: 0 0 42px;
            height: 42px;
            border: 1px solid var(--color-border);
            font-size: 22px;
        }

        .mobile-table-hint{
            display: block;
            margin: 4px 0 8px;
            font-size: 13px;
            opacity: 0.8;
        }

        .table-rules{
            max-height: 72vh;
            scroll-snap-type: x mandatory;
            scroll-padding-inline-start: 52px;
        }

        .table-rules table{
            width: max-content;
            table-layout: fixed;
        }

        .table-rules table thead th:first-child,
        .table-rules table tbody th{
            width: 52px;
            min-width: 52px;
            max-width: 52px;
            padding: 3px;
        }

        .table-rules table thead th:not(:first-child),
        .table-rules table tbody td{
            width: calc(96vw - 52px);
            min-width: calc(96vw - 52px);
            max-width: calc(96vw - 52px);
            scroll-snap-align: start;
        }

        .rule-cell{
            gap: 4px;
        }

        .clear-rule-button{
            width: 36px;
            min-width: 36px;
            height: 42px;
            font-size: 24px;
        }
    }

    .rules-view-toggle{
        display: flex;
        gap: 8px;
        margin: 14px 0 8px;
    }

    .rules-view-toggle button{
        min-height: 42px;
        min-width: 120px;
        padding: 8px 14px;
        border: 1px solid var(--color-border);
    }

    .rules-view-toggle button[aria-pressed="true"]{
        background-color: orange;
        color: black;
    }

    .text-rules{
        display: grid;
        gap: 8px;
        margin: 8px 0 14px;
    }

    .text-rules h2{
        font-size: 1.2rem;
        font-weight: 600;
    }

    .text-rules textarea{
        min-height: 180px;
        width: 100%;
        resize: vertical;
        padding: 10px;
        font: 15px/1.5 monospace;
    }

    .text-rules-error{
        color: #ff7777;
    }

    .empty-rule{
        min-height: 42px;
        min-width: 90px;
        border: 1px dashed var(--color-border);
        color: var(--color-text);
    }

    .rule-cell{
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 2px;
    }

    .clear-rule-button{
        min-width: 24px;
        width: 24px;
        height: 30px;
        color: #ff7777;
    }

    .table-rules table,
    .table-rules table td,
    .table-rules table th,
    .table-rules table thead th,
    .table-rules table tbody th{
        background-color: #2f2f2f;
    }

    .checkline{
        display: flex;
        justify-content: stretch;
        align-items: center;
        gap: 10px;
        align-content: center;
    }

    .checkline > input[type="checkbox"]{
        aspect-ratio: 1/1;
        width: 15px;
        
    }


    
</style>
