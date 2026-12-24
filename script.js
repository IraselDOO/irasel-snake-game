const VERSION = "v2.23.0 SESSIONS";
const STATE_START = 'start';
const STATE_PLAYING = 'playing';
const STATE_DEAD = 'dead';
let gameState = STATE_START;

// DOM Elements
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const ambientCanvas = document.getElementById('ambientCanvas');
const ambientCtx = ambientCanvas.getContext('2d');
const boardCanvas = document.createElement('canvas');
const boardCtx = boardCanvas.getContext('2d');

const elements = {
    score: document.getElementById('score'),
    mScore: document.getElementById('m-score'),
    apples: document.getElementById('apples'),
    mApples: document.getElementById('m-apples'),
    best: document.getElementById('bestScore'),
    mBest: document.getElementById('m-best'),
    mCurrentDelta: document.getElementById('m-currentDelta'),
    progress: document.getElementById('progressFill'),
    ratio: document.getElementById('ratioText'),
    efficiency: document.getElementById('efficiency'),
    duration: document.getElementById('sessionTime'),
    version: document.querySelectorAll('.version-overlay'),
    skipMap: document.getElementById('skipMap'),
    startScreen: document.getElementById('startScreen'),
    startBtn: document.getElementById('startBtn'),
    splitZone: document.getElementById('splitZone'),
    joystickZone: document.getElementById('joystickZone'),
    schemeSelect: document.getElementById('controlScheme'),
    schemeSelectMobile: document.getElementById('controlSchemeMobile'),
    joystickBase: document.getElementById('joystickBase'),
    joystickStick: document.getElementById('joystickStick'),
    lastScore: document.getElementById('lastScore'),
    lastSessionTime: document.getElementById('lastSessionTime'),
    avgScore: document.getElementById('avgScore'),
    avgDelta: document.getElementById('avgDelta'),
    statsSummary: document.getElementById('statsSummary'),
    leaderboardContainer: document.getElementById('leaderboardContainer'),
    leaderboardBody: document.getElementById('leaderboardBody'),
    mobileBar: document.querySelector('.mobile-stats-bar'),
    intro: document.getElementById('intro'),
    menu: document.getElementById('menu'),
    playLabel: document.getElementById('playLabel'),
    resultTitle: document.getElementById('resultTitle'),
    rank: document.getElementById('rank'),
    homeBest: document.getElementById('homeBest'),
    homeAverage: document.getElementById('homeAverage'),
    recordsBtn: document.getElementById('recordsBtn'),
    backBtn: document.getElementById('backBtn'),
    emptyRecords: document.getElementById('emptyRecords'),
    pauseScreen: document.getElementById('pauseScreen'),
    pauseMenu: document.getElementById('pauseMenu'),
    countdown: document.getElementById('countdown'),
    resumeBtn: document.getElementById('resumeBtn'),
    updateBtn: document.getElementById('updateBtn'),
    resetBestBtn: document.getElementById('resetBestBtn'),
    sessionsBtn: document.getElementById('sessionsBtn'),
    sessionsPanel: document.getElementById('sessionsPanel'),
    sessionRows: document.getElementById('sessionRows'),
    sessionSource: document.getElementById('sessionSource'),
    pauseBtnMobile: document.getElementById('pauseBtnMobile')
};

// Board dimensions
let GRID_W, GRID_H, TILE_SIZE, DEPTH;
const COLOR_BOARD_BG = '#020c14';
const COLOR_SCAR_MARK = 'rgba(0, 255, 204, 0.5)';
const COLOR_BORDER = '#00ffcc';

// State
let snake = [];
let dyingSnake = []; // Physics-based disintegration
let food = {};
let goldenFood = null;
let direction = { x: 0, y: -1 };
let inputQueue = [];
let score = 0;
const STORAGE_KEY_HISTORY = 'snakeScoreHistory';
const STORAGE_KEY_SESSIONS = 'snakeSessions';
const sessionIds = ['A', 'B', 'C'];
const allTime = makeStats(JSON.parse(localStorage.getItem(STORAGE_KEY_HISTORY) || '[]'));
allTime.best = Math.max(allTime.best, Number(localStorage.getItem('snakeHighScore')) || 0);
const sessions = new Map();
let selectedId = 'all';
let inspectedId = 'all';
loadSessions();

function makeStats(history) {
    const stats = { history, best: 0, total: 0 };
    for (const entry of history) {
        const value = Number(entry.score);
        stats.total += value;
        stats.best = Math.max(stats.best, value);
    }
    return stats;
}

function loadSessions() {
    let saved;
    try {
        saved = JSON.parse(localStorage.getItem(STORAGE_KEY_SESSIONS));
    } catch {
        // Invalid session settings must not prevent access to the original history.
        saved = null;
    }
    for (const id of sessionIds) {
        const config = saved?.slots?.[id];
        const started = Number.isFinite(config?.since) && config.since > 0;
        const since = started ? config.since : null;
        const offset = started && Number.isInteger(config.offset) && config.offset >= 0
            ? Math.min(config.offset, allTime.history.length) : allTime.history.length;
        const name = typeof config?.name === 'string' ? Array.from(config.name.trim()).slice(0, 18).join('') : '';
        // Membership is recorded once per round. Reset advances only this slot's offset.
        const history = started ? allTime.history.slice(offset).filter(entry => entry.sessions?.includes(id)) : [];
        sessions.set(id, { name, since, offset, running: started && config.running === true, ...makeStats(history) });
    }
    selectedId = sessions.get(saved?.selected)?.running ? saved.selected : 'all';
}

function persistSessions() {
    const slots = {};
    for (const [id, { name, since, offset, running }] of sessions) {
        slots[id] = { name, since, offset, running };
    }
    localStorage.setItem(STORAGE_KEY_SESSIONS, JSON.stringify({ selected: selectedId, slots }));
}

function statsFor(id = selectedId) {
    return sessions.get(id) || allTime;
}

let resumeTimer = null;
const DEATH_MS = 1100;
const route = [];
let recap = null;
let scoreFrame = null;
let sessionElapsedMs = 0;
let lastMinuteReached = 0;
let minuteBanner = null;
let foodsEaten = 0;
let isPaused = false;
let logicAccumulator = 0;
let lastRenderTime = 0;
let gameSpeed = 110;

let gridState = [];
let scarState = [];
let snakeHue = 160;
let foodHue = 340;

const boardWaves = [];
const waveDuration = 480;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let particles = [];
let ambientParticles = [];
let floatingTexts = [];
let shakeIntensity = 0;
let borderFlashTimer = 0;
let borderFlashHue = 0;

let moveProgress = 0;
let prevSnake = [];
let lastFoodTime = 0; // Active play time, excluding pause and countdown
let isDarknessActive = false;
const DARKNESS_DURATION = 10000;
const DARKNESS_WARNING = 2500;
let darknessTimer = 0;
let goldenFoodTimer = 0; // Lifespan of golden apple
let currentGoldenChance = 0.05; // Base 5%
const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
let controlScheme = isTouchDevice && window.innerWidth <= 950 ? 'split' : 'keyboard';

class AudioSystem {
    constructor() {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    playEat(durationInSeconds) {
        // 1s -> High pitch, 10s -> Low pitch
        // Range: 880Hz down to 220Hz
        const t = Math.max(1, Math.min(10, durationInSeconds));
        // Linear interpolation: freq = 880 - (t-1) * (880-220)/9
        const baseFreq = 880 - (t - 1) * (660 / 9);
        this.osc(baseFreq, 'triangle', 0.15, baseFreq * 2);
    }
    playDarknessTick(timeLeft) {
        const progress = 1 - timeLeft / DARKNESS_DURATION;
        const pitch = 440 * 2 ** (1.5 * progress);
        this.osc(pitch, 'sine', 0.085, pitch, 0.05);
    }
    playGameOver() { this.osc(220, 'sawtooth', 0.5, 50); }
    playClick() { this.osc(1200, 'sine', 0.04, 800); } // Short futuristic click
    playMinuteMilestone() {
        this.osc(523.25, 'sine', 0.15, 659.25);
        setTimeout(() => this.osc(659.25, 'triangle', 0.35, 1046.5), 120);
    }
    osc(freq, type, duration, endFreq, volume = 0.1) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(endFreq || freq, this.ctx.currentTime + duration);
        gain.gain.setValueAtTime(volume, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + duration);
        osc.connect(gain); gain.connect(this.ctx.destination);
        osc.start(); osc.stop(this.ctx.currentTime + duration);
    }
}
const audio = new AudioSystem();

function init() {
    try {
        window.addEventListener('resize', () => {
            resizeAmbient();
            updateGridDimensions();
            if (window.innerWidth <= 950 && controlScheme === 'keyboard') setControls('split');
            fitMobileBar();
            if (matchMedia('(max-width: 950px) and (orientation: landscape)').matches) pauseGame();
        });
        resizeAmbient();
        updateGridDimensions();
        updateStatsUI(0);
        initAmbientParticles();
        initMobileControls();
        initSessions();
        elements.version.forEach(v => v.textContent = VERSION);
        document.fonts.ready.then(fitMobileBar);
        showHome();
        console.log("System Ready - " + VERSION);
        requestAnimationFrame(renderLoop);
    } catch (e) {
        console.error("Init Error:", e);
        alert("Init Error: " + e.message);
    }
}

function updateGridDimensions() {
    const isMobile = window.innerWidth <= 950;
    // Preserve the current board if the window crosses the layout breakpoint mid-game.
    if (gameState === STATE_PLAYING || recap || GRID_W === (isMobile ? 18 : 24)) return;

    if (isMobile) {
        GRID_W = 18;
        GRID_H = 32; // 9:16 Portrait
        canvas.width = 540;
        canvas.height = 960;
    } else {
        GRID_W = 24;
        GRID_H = 24; // 1:1 Square Desktop
        canvas.width = 600;
        canvas.height = 600;
    }

    // Recalculate derived constants
    TILE_SIZE = canvas.width / GRID_W;
    DEPTH = TILE_SIZE * 0.15;

    // Update buffer canvas and display height
    boardCanvas.width = canvas.width;
    boardCanvas.height = canvas.height;
}

function resizeAmbient() {
    ambientCanvas.width = window.innerWidth;
    ambientCanvas.height = window.innerHeight;
}

function initAmbientParticles() {
    ambientParticles = [];
    for (let i = 0; i < 150; i++) {
        ambientParticles.push({
            x: Math.random() * window.innerWidth,
            y: Math.random() * window.innerHeight,
            size: 1 + Math.random() * 2,
            vx: (Math.random() - 0.5) * 0.4,
            vy: (Math.random() - 0.5) * 0.4,
            alpha: 0.1 + Math.random() * 0.4
        });
    }
}

function initGridState() {
    gridState = []; scarState = [];
    for (let x = 0; x < GRID_W; x++) {
        gridState[x] = []; scarState[x] = [];
        for (let y = 0; y < GRID_H; y++) {
            gridState[x][y] = 0; scarState[x][y] = false;
        }
    }
}

function startGame() {
    if (gameState === STATE_PLAYING) return;
    try {
        recap = null;
        elements.skipMap.classList.add('hidden');
        cancelAnimationFrame(scoreFrame);
        updateGridDimensions();
        elements.resetBestBtn.disabled = true;
        elements.pauseBtnMobile.disabled = false;
        snake = [{ x: 10, y: 10 }, { x: 10, y: 11 }, { x: 10, y: 12 }];
        dyingSnake = [];
        direction = { x: 0, y: -1 };
        inputQueue = [];
        particles = [];
        boardWaves.length = 0;
        floatingTexts = [];
        shakeIntensity = 0;
        isDarknessActive = false;
        darknessTimer = 0;
        currentGoldenChance = 0.05;
        prevSnake = snake.map(s => ({ ...s }));

        score = 0; foodsEaten = 0; sessionElapsedMs = 0; lastMinuteReached = 0; minuteBanner = null; gameSpeed = 110;
        goldenFood = null;
        snakeHue = 160; foodHue = (snakeHue + 180) % 360;
        borderFlashTimer = 0;
        route.length = 0;

        initGridState();
        for (let i = snake.length - 1; i >= 0; i--) recordVisit(snake[i]);
        renderBoardBuffer();

        elements.startScreen.classList.add('hidden');
        gameState = STATE_PLAYING;
        isPaused = false;
        spawnFood();
        updateStatsUI(0);
        lastFoodTime = 0;
        lastRenderTime = performance.now();
        logicAccumulator = 0;
        moveProgress = 0;
    } catch (e) {
        console.error("Start Game Error:", e);
        alert("Start Error: " + e.message);
    }
}

function recordVisit({ x, y }, crystal = false) {
    route.push({ x, y, hue: snakeHue, crystal: crystal || scarState[x][y] });
}

function gameLoop() {
    if (gameState !== STATE_PLAYING || isPaused) return;

    if (inputQueue.length > 0) {
        const next = inputQueue.shift();
        if (next.x !== -direction.x || next.y !== -direction.y) {
            direction = next;
        }
    }

    const head = { x: snake[0].x + direction.x, y: snake[0].y + direction.y };

    if (head.x < 0 || head.x >= GRID_W || head.y < 0 || head.y >= GRID_H) { gameOver(head); return; }
    const willEat = (head.x === food.x && head.y === food.y) || (goldenFood && head.x === goldenFood.x && head.y === goldenFood.y);
    const bodyLimit = willEat ? snake.length : snake.length - 1;
    for (let i = 0; i < bodyLimit; i++) {
        if (head.x === snake[i].x && head.y === snake[i].y) { gameOver(head); return; }
    }

    gridState[head.x][head.y]++;
    prevSnake = snake.map(s => ({ ...s }));
    moveProgress = 0;
    snake.unshift(head);

    if (head.x === food.x && head.y === food.y) {
        // Calculate base reward with time decay: 10 - seconds since spawn, min 1.
        const secondsElapsed = Math.floor((sessionElapsedMs - lastFoodTime) / 1000);
        let reward = Math.max(1, 10 - secondsElapsed);
        const wasDarkness = isDarknessActive;

        // Darkness Bonus (if active): apple points + snake length
        if (wasDarkness) {
            reward += snake.length;
        }

        score += reward;
        foodsEaten++;
        if (!spawnFood()) {
            recordVisit(head, true);
            gameOver();
            return;
        }
        updateStatsUI(score);

        if (wasDarkness) {
            isDarknessActive = false;
            darknessTimer = 0;
            spawnParticles(head.x, head.y, 60, 40); // Flash of light
        }

        head.hasFood = true; scarState[head.x][head.y] = true;
        borderFlashTimer = 1.0; borderFlashHue = foodHue;
        shakeIntensity = 12;

        const eatDuration = (sessionElapsedMs - lastFoodTime) / 1000;
        audio.playEat(eatDuration);
        lastFoodTime = sessionElapsedMs;

        spawnParticles(head.x, head.y, foodHue);
        spawnFloatingText(head.x, head.y, `+${reward}`, wasDarkness ? "#00ffcc" : "#fff");

        snakeHue = (snakeHue + 5) % 360; foodHue = (snakeHue + 180) % 360;
        if (gameSpeed > 60) gameSpeed -= 1;
    } else if (goldenFood && head.x === goldenFood.x && head.y === goldenFood.y) {
        const reward = 5;
        score += reward; foodsEaten++; goldenFood = null; updateStatsUI(score);
        head.hasFood = true; scarState[head.x][head.y] = true;
        isDarknessActive = true;
        darknessTimer = DARKNESS_DURATION;
        shakeIntensity = 25;
        audio.playEat(2);
        spawnParticles(head.x, head.y, 45);
        spawnFloatingText(head.x, head.y, "DARKNESS", "#ffd700");
        gameSpeed = Math.max(60, gameSpeed - 2);
    } else {
        snake.pop();
    }
    // The pickup step is drawn in the new hue, including the head.
    recordVisit(head, !!willEat);
    // A visit becomes visible only after both head and neck have left the tile.
    const oldNeck = prevSnake[1];
    renderBoardTile(oldNeck.x, oldNeck.y);
    if (willEat) {
        renderBoardTile(head.x, head.y);
        if (!reducedMotion.matches) {
            boardWaves.push({ x: head.x, y: head.y, start: sessionElapsedMs, golden: isDarknessActive });
        }
    }
}

function drawAmbientDust(dt) {
    const time = performance.now() * 0.001;
    const speedMult = (gameState === STATE_PLAYING) ? 1 + (110 - gameSpeed) / 20 : 0.5;
    const spd = (dt / 16.67) * speedMult;

    ambientCtx.clearRect(0, 0, ambientCanvas.width, ambientCanvas.height);
    for (let p of ambientParticles) {
        p.x += p.vx * spd; p.y += p.vy * spd;
        if (p.x < 0) p.x = ambientCanvas.width; if (p.x > ambientCanvas.width) p.x = 0;
        if (p.y < 0) p.y = ambientCanvas.height; if (p.y > ambientCanvas.height) p.y = 0;
        const flicker = 0.8 + Math.sin(time * 5 + p.x) * 0.2;
        ambientCtx.fillStyle = `rgba(180, 255, 240, ${p.alpha * flicker})`;
        ambientCtx.beginPath(); ambientCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ambientCtx.fill();
    }
}

function renderLoop(currentTime) {
    requestAnimationFrame(renderLoop);
    const dt = Math.max(0, Math.min(100, currentTime - lastRenderTime));
    lastRenderTime = currentTime;
    if (isPaused) return;
    drawAmbientDust(dt);
    if (!elements.startScreen.classList.contains('hidden')) return;
    if (recap && currentTime >= recap.start) {
        renderRouteMap(currentTime - recap.start);
        return;
    }

    if (gameState === STATE_PLAYING) {
        sessionElapsedMs += dt;
        updateTimerUI();
        const currentMinute = Math.floor(sessionElapsedMs / 60000);
        if (currentMinute > lastMinuteReached) {
            lastMinuteReached = currentMinute;
            triggerMinuteMilestone(currentMinute);
        }
        logicAccumulator += dt;
        while (logicAccumulator >= gameSpeed) {
            gameLoop();
            logicAccumulator -= gameSpeed;
        }
        // Sub-pixel interpolation factor
        moveProgress = logicAccumulator / gameSpeed;
    }

    let dx = 0, dy = 0;
    if (shakeIntensity > 0) {
        dx = (Math.random() - 0.5) * shakeIntensity; dy = (Math.random() - 0.5) * shakeIntensity;
        shakeIntensity *= Math.pow(0.9, dt / 16.67);
    }
    if (borderFlashTimer > 0) borderFlashTimer -= (0.05 * dt / 16.67);
    if (isDarknessActive && gameState === STATE_PLAYING) {
        const previous = darknessTimer;
        darknessTimer = Math.max(0, previous - dt);
        const interval = darknessTimer <= DARKNESS_WARNING ? 500 : 1000;
        // Cross each countdown boundary once, using game time so pause freezes the sound.
        if (darknessTimer === 0) {
            isDarknessActive = false;
        } else if (Math.ceil(previous / interval) !== Math.ceil(darknessTimer / interval)) {
            audio.playDarknessTick(darknessTimer);
        }
    }

    if (goldenFood) {
        goldenFoodTimer -= dt;
        if (goldenFoodTimer <= 0) {
            goldenFood = null;
            currentGoldenChance = 0.01; // Penalty: chance drops to 1% if missed
        }
    }

    ctx.save();
    ctx.translate(dx, dy);

    if (isDarknessActive && gameState === STATE_PLAYING) {
        // DRAW IN DARKNESS
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.save();
        // Create Highlight Beam
        const headPos = {
            x: (snake[0].x + direction.x * moveProgress) * TILE_SIZE + TILE_SIZE / 2,
            y: (snake[0].y + direction.y * moveProgress) * TILE_SIZE + TILE_SIZE / 2
        };
        const beamAngle = Math.atan2(direction.y, direction.x);

        ctx.beginPath();
        ctx.moveTo(headPos.x, headPos.y);
        ctx.arc(headPos.x, headPos.y, 800, beamAngle - Math.PI / 10, beamAngle + Math.PI / 10); // Narrower beam (18 deg each side)
        ctx.closePath();
        ctx.clip();

        drawBoardSurface();

        if (gameState !== STATE_START) {
            const foodColors = getThemeColors(foodHue);
            const pulse = 1 + Math.sin(Date.now() * 0.006) * 0.15;
            drawCrystal3D(food.x, food.y, foodColors, pulse);
        }
        ctx.restore();

        // Always draw snake in darkness so user knows where they are
        drawSnake(currentTime, dt);
    } else {
        // REGULAR DRAWING
        drawBoardSurface();

        if (gameState !== STATE_START) {
            const foodColors = getThemeColors(foodHue);
            const pulse = 1 + Math.sin(Date.now() * 0.006) * 0.15;

            if (gameState === STATE_PLAYING) {
                drawCrystal3D(food.x, food.y, foodColors, pulse);
                if (goldenFood) {
                    const isExpiring = goldenFoodTimer < 1500;
                    const blinkVisible = !isExpiring || Math.sin(Date.now() * 0.03) > -0.2;
                    if (blinkVisible) {
                        drawDiamond3D(goldenFood.x, goldenFood.y, { top: '#ffd700', side: '#b8860b', glow: '#fff700' }, true, pulse * 1.2, true);
                    }
                    // Countdown ring around golden apple
                    const gfProgress = Math.max(0, goldenFoodTimer / 5000);
                    const gcx = goldenFood.x * TILE_SIZE + TILE_SIZE / 2;
                    const gcy = goldenFood.y * TILE_SIZE + TILE_SIZE / 2;
                    ctx.save();
                    ctx.strokeStyle = isExpiring ? '#ff5b7d' : '#ffd700';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(gcx, gcy, TILE_SIZE * 0.65, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * gfProgress);
                    ctx.stroke();
                    ctx.restore();
                }
            }
            drawSnake(currentTime, dt);
        }
    }

    renderParticles(dt);
    renderFloatingTexts(dt);
    renderMinuteBanner(dt);
    ctx.restore();
    ctx.filter = 'none';

    // Draw outside the shake transform so the timer stays on the board edge.
    if (isDarknessActive && gameState === STATE_PLAYING) {
        const width = canvas.width * darknessTimer / DARKNESS_DURATION;
        ctx.save();
        ctx.fillStyle = '#362c1b';
        ctx.fillRect(0, 0, canvas.width, 5);
        ctx.fillStyle = darknessTimer <= DARKNESS_WARNING ? '#ff5b7d' : '#ffda60';
        ctx.fillRect((canvas.width - width) / 2, 0, width, 5);
        ctx.restore();
    }
}

function drawSnake(currentTime, dt) {
    const spd = dt / 16.67;
    const snakeColors = getThemeColors(snakeHue);
    const targetSnake = (gameState === STATE_DEAD) ? dyingSnake : snake;

    // Draw glowing cybernetic spine connecting segments
    if (gameState !== STATE_DEAD && targetSnake.length > 1) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < targetSnake.length; i++) {
            const s = targetSnake[i];
            const ps = prevSnake[i] || s;
            const px = (ps.x + (s.x - ps.x) * moveProgress) * TILE_SIZE + TILE_SIZE / 2;
            const py = (ps.y + (s.y - ps.y) * moveProgress) * TILE_SIZE + TILE_SIZE / 2;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = TILE_SIZE * 0.36;
        ctx.strokeStyle = snakeColors.side;
        ctx.shadowColor = snakeColors.glow;
        ctx.shadowBlur = 12;
        ctx.stroke();

        ctx.lineWidth = TILE_SIZE * 0.14;
        ctx.strokeStyle = `hsla(${snakeHue}, 100%, 75%, 0.7)`;
        ctx.stroke();
        ctx.restore();
    }

    for (let i = targetSnake.length - 1; i >= 0; i--) {
        const s = targetSnake[i];
        let ix, iy, alpha = 1, angle = 0;

        if (gameState === STATE_DEAD) {
            ix = s.x; iy = s.y; alpha = Math.max(0, s.life);
            s.x += s.vx * spd; s.y += s.vy * spd;
            s.vy += 0.05 * spd; // Heavier gravity (was 0.02)
            s.life -= 0.015 * spd; // Fade slightly faster
        } else {
            const ps = prevSnake[i] || s;
            ix = ps.x + (s.x - ps.x) * moveProgress;
            iy = ps.y + (s.y - ps.y) * moveProgress;

            if (i === 0 && inputQueue.length > 0) {
                // PREDICTIVE TURN: Look at queued input immediately
                const nextDir = inputQueue[0];
                angle = Math.atan2(nextDir.y, nextDir.x);
            } else if (i < snake.length - 1) {
                const next = snake[i + 1];
                angle = Math.atan2(s.y - next.y, s.x - next.x);
            }
        }

        const isHead = (i === 0 && gameState !== STATE_DEAD);
        let sc = isHead ? 1.3 : 1;
        if (i === targetSnake.length - 1) sc = 0.7 * (1 - moveProgress * 0.3); // Smooth tail shrinking

        if (s.hasFood && gameState !== STATE_DEAD) {
            // Breathing pulse: 1.0 to 1.4 scale
            const pulse = 0.2 * Math.sin(currentTime * 0.01 + i * 0.5);
            sc += (0.2 + pulse);

            // Occasional "energy dust" particles
            if (Math.random() < 0.15) {
                spawnParticles(ix, iy, snakeHue, 1, 0.2); // Tiny, slow particles
            }
        }

        ctx.globalAlpha = alpha;
        const shape = s.hasFood ? 'triangle' : 'cube';
        const eyeColor = isHead ? `hsl(${(snakeHue + 180) % 360}, 100%, 70%)` : '#fff';
        drawBlockSmooth3D(ix, iy, snakeColors, isHead, sc, s.hasFood, angle, shape, eyeColor);
    }
    ctx.globalAlpha = 1;
}

function drawCrystal3D(gx, gy, colors, pulse) {
    const cx = gx * TILE_SIZE + TILE_SIZE / 2;
    const cy = gy * TILE_SIZE + TILE_SIZE / 2;
    const radius = TILE_SIZE * 0.44 * pulse;
    ctx.save();
    ctx.translate(cx, cy);
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, TILE_SIZE * 1.55);
    halo.addColorStop(0, colors.glow);
    halo.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.28 * pulse;
    ctx.fillStyle = halo;
    ctx.fillRect(-2 * TILE_SIZE, -2 * TILE_SIZE, 4 * TILE_SIZE, 4 * TILE_SIZE);
    ctx.globalAlpha = 1;
    ctx.scale(radius * 0.83, radius);
    ctx.fillStyle = colors.top;
    ctx.shadowColor = colors.glow;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.lineTo(1, 0);
    ctx.lineTo(0, 1);
    ctx.lineTo(-1, 0);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = colors.side;
    ctx.beginPath();
    ctx.moveTo(-1, 0);
    ctx.lineTo(0, 1);
    ctx.lineTo(1, 0);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.64)';
    ctx.beginPath();
    ctx.moveTo(-1, 0);
    ctx.lineTo(0, -1);
    ctx.lineTo(0.3, 0);
    ctx.fill();
    ctx.fillStyle = colors.top;
    ctx.beginPath();
    ctx.moveTo(-0.3, 0);
    ctx.lineTo(0.3, 0);
    ctx.lineTo(0, 1);
    ctx.fill();
    ctx.restore();
}

function drawDiamond3D(gx, gy, colors, pulse = false, scale = 1, shimmer = false) {
    const cx = gx * TILE_SIZE + TILE_SIZE / 2; const cy = gy * TILE_SIZE + TILE_SIZE / 2;
    const sz = (TILE_SIZE / 2 - 4) * scale; const d = DEPTH * scale;
    ctx.fillStyle = colors.side;
    ctx.beginPath(); ctx.moveTo(cx, cy - sz + d); ctx.lineTo(cx + sz, cy + d); ctx.lineTo(cx, cy + sz + d); ctx.lineTo(cx - sz, cy + d); ctx.closePath(); ctx.fill();
    ctx.fillStyle = colors.top; if (pulse) { ctx.shadowColor = colors.glow; ctx.shadowBlur = 20; }
    ctx.beginPath(); ctx.moveTo(cx, cy - sz); ctx.lineTo(cx + sz, cy); ctx.lineTo(cx, cy + sz); ctx.lineTo(cx - sz, cy); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    if (shimmer) {
        ctx.fillStyle = `rgba(255,255,255,${0.3 + 0.4 * Math.sin(Date.now() * 0.02)})`;
        ctx.beginPath(); ctx.moveTo(cx, cy - sz); ctx.lineTo(cx + sz / 2, cy - sz / 2); ctx.lineTo(cx, cy); ctx.lineTo(cx - sz / 2, cy - sz / 2); ctx.closePath(); ctx.fill();
    }
}

function drawBlockSmooth3D(fx, fy, colors, head = false, scale = 1, shm = false, angle = 0, shape = 'cube', eyeColor = '#fff') {
    const size = (TILE_SIZE - 6) * scale;
    const x = fx * TILE_SIZE + TILE_SIZE / 2;
    const y = fy * TILE_SIZE + TILE_SIZE / 2;
    const r = 4 * scale; const d = DEPTH * scale;
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle);

    if (shape === 'triangle') {
        const sz = size / 2;
        // 3D Triangle Side (Shadow)
        ctx.fillStyle = colors.side;
        ctx.beginPath();
        ctx.moveTo(0, -sz + d); ctx.lineTo(sz, sz + d); ctx.lineTo(-sz, sz + d);
        ctx.closePath(); ctx.fill();

        // 3D Triangle Top
        ctx.fillStyle = colors.top;
        ctx.shadowColor = colors.glow; ctx.shadowBlur = 20;
        ctx.beginPath();
        ctx.moveTo(0, -sz); ctx.lineTo(sz, sz); ctx.lineTo(-sz, sz);
        ctx.closePath(); ctx.fill();
    } else {
        // Standard Cube
        ctx.fillStyle = colors.side; drawRoundedRect(-size / 2, -size / 2 + d, size, size, r); ctx.fill();
        ctx.fillStyle = colors.top; if (head) { ctx.shadowColor = colors.glow; ctx.shadowBlur = 20; }
        drawRoundedRect(-size / 2, -size / 2, size, size, r); ctx.fill();
    }

    if (head) {
        ctx.shadowBlur = 10; ctx.shadowColor = eyeColor; ctx.fillStyle = eyeColor; ctx.beginPath();
        ctx.arc(size / 4, -size / 4, 3 * scale, 0, Math.PI * 2); ctx.arc(size / 4, size / 4, 3 * scale, 0, Math.PI * 2); ctx.fill();
    }

    if (shm) {
        // Restore white flash pulse + subtle energy glow
        const flash = 0.2 + 0.3 * Math.sin(performance.now() * 0.02);
        ctx.fillStyle = `rgba(255,255,255,${flash})`;
        if (shape === 'triangle') {
            const sz = size / 2;
            ctx.beginPath(); ctx.moveTo(0, -sz); ctx.lineTo(sz, sz); ctx.lineTo(-sz, sz); ctx.closePath();
        } else {
            drawRoundedRect(-size / 2, -size / 2, size, size, r);
        }
        ctx.fill();
    }
    ctx.restore(); ctx.shadowBlur = 0;
}

function drawRoundedRect(x, y, w, h, r) {
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); }
    ctx.closePath();
}

function renderBoardBuffer() {
    boardCtx.fillStyle = COLOR_BOARD_BG;
    boardCtx.fillRect(0, 0, boardCanvas.width, boardCanvas.height);
    for (let x = 0; x < GRID_W; x++) {
        for (let y = 0; y < GRID_H; y++) renderBoardTile(x, y);
    }
}

function renderBoardTile(x, y) {
    const px = x * TILE_SIZE;
    const py = y * TILE_SIZE;
    // Clear the one-pixel shadow below this tile, preserving the shadow above it.
    boardCtx.fillStyle = COLOR_BOARD_BG;
    boardCtx.fillRect(px, py + 1, TILE_SIZE, TILE_SIZE);

    const [head, neck] = snake;
    const pending = (x === head.x && y === head.y) || (x === neck.x && y === neck.y);
    const hitCount = Math.max(0, gridState[x][y] - (pending ? 1 : 0));
    const size = TILE_SIZE - 4;
    const r = 4;
    const center = px + TILE_SIZE / 2; const middle = py + TILE_SIZE / 2;

    if (hitCount === 0) {
        // Convex Cell (Raised) - Enhanced
        const d = 3;
        // Side Shadow (Volume)
        boardCtx.fillStyle = '#071520';
        drawRoundedRectInCtx(boardCtx, px + 2, py + 2 + d, size, size, r); boardCtx.fill();

        // Top Face Gradient
        const grad = boardCtx.createLinearGradient(px, py, px + size, py + size);
        grad.addColorStop(0, '#18364a');
        grad.addColorStop(1, '#0c202f');
        boardCtx.fillStyle = grad;
        drawRoundedRectInCtx(boardCtx, px + 2, py + 2, size, size, r); boardCtx.fill();

        // Top Edge Highlight (Soft Glint)
        boardCtx.fillStyle = 'rgba(129, 224, 244, 0.08)';
        drawRoundedRectInCtx(boardCtx, px + 2, py + 2, size, 2, 1); boardCtx.fill();
    } else {
        // Concave Cell (Sunken) - Enhanced
        const brightness = Math.max(2, 18 - 2 * hitCount); // Darkens through the eighth visit.

        // 1. Wall/Shadow (Darkest)
        boardCtx.fillStyle = '#020205';
        drawRoundedRectInCtx(boardCtx, px + 2, py + 2, size, size, r); boardCtx.fill();

        // 2. Floor with Inner Shadow Gradient
        const floorGrad = boardCtx.createLinearGradient(px, py, px, py + size);
        floorGrad.addColorStop(0, `hsl(204, 47%, ${brightness * 0.4}%)`); // Deep shadow at top
        floorGrad.addColorStop(1, `hsl(204, 47%, ${brightness}%)`);       // Lighter at bottom
        boardCtx.fillStyle = floorGrad;
        drawRoundedRectInCtx(boardCtx, px + 2, py + 5, size, size - 3, r); boardCtx.fill();

        // 3. Rim Highlight (Crisp "Step" Edge)
        boardCtx.fillStyle = `hsl(200, 40%, ${5 + 2 * brightness}%)`;
        boardCtx.fillRect(px + 4, py + size, size - 4, 1.5);
    }

    if (scarState[x][y]) {
        boardCtx.save();
        boardCtx.strokeStyle = COLOR_SCAR_MARK;
        boardCtx.lineWidth = 1.3;
        const dSz = 3.5;
        boardCtx.beginPath();
        boardCtx.moveTo(center, middle - dSz);
        boardCtx.lineTo(center + dSz, middle);
        boardCtx.lineTo(center, middle + dSz);
        boardCtx.lineTo(center - dSz, middle);
        boardCtx.closePath();
        boardCtx.stroke();
        boardCtx.restore();
    }
}

function drawRoundedRectInCtx(c, x, y, w, h, r) {
    c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r);
    else { c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); }
    c.closePath();
}

// Draw on the live canvas, inside the flashlight clip, without changing the cached trail.
function drawBoardSurface() {
    ctx.drawImage(boardCanvas, 0, 0);
    if (boardWaves.length && gameState === STATE_PLAYING) {
        ctx.save();
        ctx.lineWidth = 1.65;
        for (let i = boardWaves.length - 1; i >= 0; i--) {
            const wave = boardWaves[i];
            const progress = (sessionElapsedMs - wave.start) / waveDuration;
            if (progress >= 1 || reducedMotion.matches) {
                boardWaves.splice(i, 1);
                continue;
            }
            const radius = progress * 5.75;
            const reach = Math.ceil(radius);
            ctx.strokeStyle = ctx.fillStyle = wave.golden ? '#ffda60' : '#48ffda';
            for (let x = Math.max(0, wave.x - reach); x <= Math.min(GRID_W - 1, wave.x + reach); x++) {
                for (let y = Math.max(0, wave.y - reach); y <= Math.min(GRID_H - 1, wave.y + reach); y++) {
                    const distance = Math.hypot(x - wave.x, y - wave.y);
                    const level = 1 - Math.abs(distance - radius);
                    if (level <= 0) continue;
                    drawRoundedRect(x * TILE_SIZE + 2, y * TILE_SIZE + 2, TILE_SIZE - 4, TILE_SIZE - 4, 4);
                    ctx.globalAlpha = level * (1 - progress);
                    ctx.stroke();
                    ctx.globalAlpha *= 0.22;
                    ctx.fill();
                }
            }
        }
        ctx.restore();
    }
    drawBoardBorder();
}

function drawBoardBorder() {
    ctx.strokeStyle = (borderFlashTimer > 0) ? `hsl(${borderFlashHue}, 100%, 60%)` : COLOR_BORDER;
    ctx.lineWidth = (borderFlashTimer > 0) ? 6 : 2;
    ctx.shadowBlur = (borderFlashTimer > 0) ? 40 : 15; ctx.shadowColor = ctx.strokeStyle;
    ctx.strokeRect(0, 0, canvas.width, canvas.height); ctx.shadowBlur = 0;
}

function spawnFood() {
    const id = p => p.y * GRID_W + p.x;
    const occupied = new Set(snake.map(id));
    const free = [];
    for (let i = 0; i < GRID_W * GRID_H; i++) {
        if (!occupied.has(i)) free.push(i);
    }
    if (!free.length) return false;
    if (goldenFood && free.length > 1 && !occupied.has(id(goldenFood))) free.splice(free.indexOf(id(goldenFood)), 1);
    else goldenFood = null;

    function takeCell() {
        const i = free.splice(Math.floor(Math.random() * free.length), 1)[0];
        return { x: i % GRID_W, y: Math.floor(i / GRID_W) };
    }
    food = takeCell();
    if (free.length && Math.random() < currentGoldenChance) {
        goldenFood = takeCell();
        goldenFoodTimer = 5000;
        currentGoldenChance = 0.05;
    } else {
        currentGoldenChance = Math.min(0.40, currentGoldenChance + 0.02);
    }
    return true;
}

function getThemeColors(h) { return { top: `hsl(${h}, 100%, 50%)`, side: `hsl(${h}, 100%, 30%)`, glow: `hsl(${h}, 100%, 50%)` }; }

function spawnParticles(gx, gy, h, count = 15, speedMult = 1) {
    const cx = gx * TILE_SIZE + TILE_SIZE / 2; const cy = gy * TILE_SIZE + TILE_SIZE / 2;
    for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2; const s = (1 + Math.random() * 4) * speedMult;
        particles.push({ x: cx, y: cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, hue: h, sz: 2 + Math.random() * 4 });
    }
}

function renderParticles(dt) {
    const spd = dt / 16.67;
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]; p.x += p.vx * spd; p.y += p.vy * spd; p.life -= 0.03 * spd;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        ctx.fillStyle = `hsla(${p.hue}, 100%, 60%, ${p.life})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.sz * p.life, 0, Math.PI * 2); ctx.fill();
    }
}

function spawnFloatingText(gx, gy, t, c = "#fff") { floatingTexts.push({ x: gx * TILE_SIZE + TILE_SIZE / 2, y: gy * TILE_SIZE, text: t, life: 1, off: 0, col: c }); }

function renderFloatingTexts(dt) {
    const spd = dt / 16.67;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
        const f = floatingTexts[i];
        f.off -= (spd * 0.7);
        f.life -= 0.015 * spd;
        if (f.life <= 0) { floatingTexts.splice(i, 1); continue; }

        const progress = 1 - f.life;
        const scale = 0.8 + Math.sin(progress * Math.PI * 0.5) * 0.55;
        ctx.save();
        ctx.font = 'bold 30px Orbitron, sans-serif';
        const halfWidth = ctx.measureText(f.text).width * scale / 2 + 8;
        ctx.translate(Math.max(halfWidth, Math.min(canvas.width - halfWidth, f.x)),
            Math.max(30, f.y + f.off));
        ctx.scale(scale, scale);
        ctx.globalAlpha = f.life;

        // 1. Draw thick stroke for contrast on ANY background
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 4;
        ctx.strokeText(f.text, 0, 0);

        // 2. Draw the main colored text
        ctx.fillStyle = f.col;
        ctx.shadowColor = f.col;
        ctx.shadowBlur = 15;
        ctx.fillText(f.text, 0, 0);

        ctx.restore();
    }
}

function formatDuration(ms) {
    const totalSec = Math.floor(ms / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return mins > 0 ? `${mins}m ${secs.toString().padStart(2, '0')}s` : `${secs}s`;
}

function updateTimerUI(elapsed = sessionElapsedMs, crystals = foodsEaten) {
    const formatted = formatDuration(elapsed);
    const efficiency = crystals ? (elapsed / (crystals * 1000)).toFixed(1) + 's' : '0s';
    if (elements.duration.textContent !== formatted) elements.duration.textContent = formatted;
    if (elements.efficiency.textContent !== efficiency) elements.efficiency.textContent = efficiency;
}

function triggerMinuteMilestone(mins) {
    audio.playMinuteMilestone();
    borderFlashTimer = 1.5;
    borderFlashHue = 180;
    shakeIntensity = 18;
    minuteBanner = { text: `${mins} MIN`, life: 1.0, scale: 0.5 };
}

function renderMinuteBanner(dt) {
    if (!minuteBanner) return;
    const spd = dt / 16.67;
    minuteBanner.life -= 0.012 * spd;
    minuteBanner.scale += (1.2 - minuteBanner.scale) * 0.1 * spd;
    if (minuteBanner.life <= 0) { minuteBanner = null; return; }

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 3);
    ctx.scale(minuteBanner.scale, minuteBanner.scale);
    ctx.globalAlpha = Math.min(1, minuteBanner.life * 1.5);
    ctx.font = 'bold 48px Orbitron';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 25;
    ctx.fillStyle = '#00ffcc';
    ctx.fillText(minuteBanner.text, 0, 0);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeText(minuteBanner.text, 0, 0);
    ctx.restore();
}

function fitMobileBar() {
    const bar = elements.mobileBar;
    if (!bar.clientWidth) return;
    bar.style.removeProperty('--hud-size');
    bar.classList.remove('compact');
    if (bar.scrollWidth <= bar.clientWidth) return;
    bar.classList.add('compact');
    for (let size = 13; size >= 10 && bar.scrollWidth > bar.clientWidth; size--) {
        bar.style.setProperty('--hud-size', size + 'px');
    }
}

function updateStatsUI(s, delta = gameState === STATE_START ? 0 : getProjectedAverageDelta(s), showRound = true) {
    const crystals = showRound ? foodsEaten : 0;
    elements.score.textContent = elements.mScore.textContent = s;
    elements.apples.textContent = elements.mApples.textContent = crystals;
    const highScore = statsFor().best;
    elements.best.textContent = elements.mBest.textContent = highScore;

    const ratio = highScore > 0 ? Math.min(100, Math.floor((s / highScore) * 100)) : 0;
    elements.progress.style.width = ratio + '%';
    elements.ratio.textContent = ratio + '% of Best';

    applyDeltaIndicator(elements.mCurrentDelta, delta);
    fitMobileBar();
    updateTimerUI(showRound ? sessionElapsedMs : 0, crystals);
}

function showHome() {
    updateSourceLabel();
    elements.homeBest.textContent = statsFor().best;
    elements.homeAverage.textContent = getAverageScorePrecise().toFixed(2);
    elements.intro.classList.remove('hidden');
    elements.statsSummary.classList.add('hidden');
    elements.playLabel.textContent = 'Play';
    if (elements.sessionsPanel.classList.contains('hidden')) showRecords(false);
}

function gameOver(impact = snake[0]) {
    if (gameState !== STATE_PLAYING || isPaused) return;
    gameState = STATE_DEAD;
    audio.playGameOver();
    shakeIntensity = 40;
    elements.pauseBtnMobile.disabled = true;

    dyingSnake = snake.map(s => ({
        x: s.x, y: s.y,
        vx: (Math.random() - 0.5) * 0.8,
        vy: (Math.random() - 0.5) * 0.8 - 0.5,
        life: 1.0 + Math.random() * 0.5, hasFood: s.hasFood, angle: Math.random() * 0.2
    }));
    for (const s of snake) spawnParticles(s.x, s.y, snakeHue, 20);

    const stats = statsFor();
    const isRecord = score > stats.best;
    const profile = performanceProfile(stats.history, score);
    const delta = getProjectedAverageDelta(score);
    const entry = saveScore(score, formatDuration(sessionElapsedMs));
    updateStatsUI(score, delta);
    renderResult(entry, profile, delta, isRecord);

    const modes = ['fade', 'replay', 'wave'];
    recap = {
        start: performance.now() + DEATH_MS,
        mode: modes[Math.floor(Math.random() * modes.length)],
        impact, percentile: profile?.percentile ?? 0, points: entry.score,
        cursor: 0, visits: null
    };
}

function renderResult(entry, profile, delta, isRecord) {
    updateSourceLabel();
    elements.intro.classList.add('hidden');
    elements.statsSummary.classList.remove('hidden');
    elements.statsSummary.classList.toggle('record', isRecord);
    elements.resultTitle.textContent = isRecord ? 'New record' : 'Game over';
    elements.lastSessionTime.textContent = entry.duration;
    elements.avgScore.textContent = getAverageScorePrecise().toFixed(2);
    applyDeltaIndicator(elements.avgDelta, delta);
    showPerformance(profile, entry.score);
    elements.playLabel.textContent = 'Play again';
}

function showResults() {
    if (!recap) return;
    const { points, percentile } = recap;
    recap = null;
    elements.skipMap.classList.add('hidden');
    elements.startScreen.classList.remove('hidden');
    elements.resetBestBtn.disabled = false;
    animateScore(points, percentile);
}

function prepareRouteMap() {
    elements.skipMap.classList.remove('hidden');
    if (reducedMotion.matches) recap.mode = 'still';
    if (recap.mode === 'replay') {
        recap.visits = route;
    } else {
        // Collapse revisits for simultaneous reveals, keeping the final hue.
        const cells = new Map();
        for (const visit of route) {
            const id = visit.y * GRID_W + visit.x;
            cells.set(id, { ...visit });
        }
        recap.visits = [...cells.values()];
        if (recap.mode === 'wave') {
            const { x, y } = recap.impact;
            for (const cell of recap.visits) cell.distance = Math.hypot(cell.x - x, cell.y - y);
            recap.visits.sort((a, b) => a.distance - b.distance);
            recap.radius = recap.visits.at(-1).distance;
        }
    }
    // The gameplay buffer is no longer needed. Paint each reveal into it just once.
    boardCtx.fillStyle = 'rgba(0, 6, 14, 0.6)';
    boardCtx.fillRect(0, 0, canvas.width, canvas.height);
}

function paintVisit({ x, y, hue, crystal }) {
    const px = x * TILE_SIZE, py = y * TILE_SIZE, size = TILE_SIZE - 4;
    boardCtx.fillStyle = COLOR_BOARD_BG;
    boardCtx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
    const face = boardCtx.createLinearGradient(px, py, px + size, py + size);
    face.addColorStop(0, `hsl(${hue}, 92%, 63%)`);
    face.addColorStop(1, `hsl(${hue}, 94%, 34%)`);
    boardCtx.fillStyle = face;
    drawRoundedRectInCtx(boardCtx, px + 2, py + 2, size, size, 4);
    boardCtx.fill();
    boardCtx.fillStyle = 'rgba(255,255,255,0.28)';
    boardCtx.fillRect(px + 6, py + 3, size - 8, 1.5);
    if (!crystal) return;
    boardCtx.save();
    boardCtx.translate(px + TILE_SIZE / 2, py + TILE_SIZE / 2);
    boardCtx.rotate(Math.PI / 4);
    boardCtx.strokeStyle = '#072234';
    boardCtx.lineWidth = 3;
    boardCtx.strokeRect(-4, -4, 8, 8);
    boardCtx.shadowColor = '#ffffff';
    boardCtx.shadowBlur = 5;
    boardCtx.fillStyle = '#ffffff';
    boardCtx.fillRect(-4, -4, 8, 8);
    boardCtx.restore();
}

function renderRouteMap(elapsed) {
    if (recap.complete) return;
    if (!recap.visits) prepareRouteMap();
    const { mode, visits, impact } = recap;
    const duration = mode === 'fade' ? 1400 : 1900;
    const progress = mode === 'still' ? 1 : Math.min(1, elapsed / duration);
    const radius = mode === 'wave' ? recap.radius * progress : 0;
    const count = mode === 'replay' ? Math.ceil(progress * visits.length) : visits.length;
    while (recap.cursor < count) {
        const cell = visits[recap.cursor];
        if (mode === 'wave' && cell.distance > radius) break;
        paintVisit(cell);
        recap.cursor++;
    }

    ctx.save();
    ctx.fillStyle = COLOR_BOARD_BG;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (mode === 'fade') ctx.globalAlpha = 1 - (1 - progress) ** 2;
    ctx.drawImage(boardCanvas, 0, 0);
    ctx.globalAlpha = 1;
    if (mode === 'wave' && progress < 1) {
        ctx.beginPath();
        ctx.arc((impact.x + 0.5) * TILE_SIZE, (impact.y + 0.5) * TILE_SIZE, radius * TILE_SIZE, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(150, 255, 244, 0.55)';
        ctx.lineWidth = 2;
        ctx.stroke();
    } else if (mode === 'replay' && recap.cursor && progress < 1) {
        const { x, y } = visits[recap.cursor - 1];
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        drawRoundedRect(x * TILE_SIZE + 1, y * TILE_SIZE + 1, TILE_SIZE - 2, TILE_SIZE - 2, 5);
        ctx.stroke();
    }
    ctx.restore();
    recap.complete = progress === 1;
}

// Compare with completed games only. Ties share a rank but do not count as wins.
function performanceProfile(history, points) {
    if (!history.length) return null;
    let lower = 0, rank = 1, sum = 0, max = points;
    for (const entry of history) {
        const value = Number(entry.score);
        if (value < points) lower++;
        if (value > points) rank++;
        sum += value;
        max = Math.max(max, value);
    }

    // Keep the buckets readable (10, 20, 25, 50, ...) and include the current score.
    const target = Math.max(1, (max + 1) / 18);
    const unit = 10 ** Math.floor(Math.log10(target));
    const step = [1, 2, 2.5, 5, 10].map(n => n * unit).find(n => Number.isInteger(n) && n >= target);
    const count = Math.max(2, Math.floor(max / step) + 1);
    const bins = Array(count).fill(0);
    for (const entry of history) bins[Math.floor(entry.score / step)]++;

    const index = Math.floor(points / step);
    return {
        rank, bins, step, index, average: sum / history.length,
        tied: history.length > lower + rank - 1,
        percentile: lower / history.length,
        share: bins[index] / history.length,
        smooth: history.length >= 25 && bins.filter(Boolean).length > 2
    };
}

function formatShare(fraction) {
    if (fraction > 0 && fraction < 0.01) return '<1%';
    if (fraction < 1 && fraction > 0.99) return '>99%';
    return Math.round(fraction * 100) + '%';
}

// Use the harmonic mean on slopes and a flat tangent at peaks and valleys.
// This preserves each bucket's frequency without overshooting the data.
function distributionShape(bins, position, smooth) {
    const width = 360 / bins.length;
    const peak = Math.max(...bins);
    const heights = bins.map(n => 80 - 70 * n / peak);
    const slopes = heights.map((height, i) => {
        if (i === 0 || i === heights.length - 1) return 0;
        const left = height - heights[i - 1], right = heights[i + 1] - height;
        return left * right > 0 ? 2 * left * right / (left + right) : 0;
    });

    let path = 'M0 ' + heights[0];
    let markerY = heights[Math.floor(position)];
    if (smooth) path += ' H' + width / 2;
    for (let i = 1; i < bins.length; i++) {
        const x = i * width;
        if (!smooth) {
            path += ` H${x} V${heights[i]}`;
            continue;
        }

        const from = heights[i - 1], to = heights[i];
        const a = from + slopes[i - 1] / 3, b = to - slopes[i] / 3;
        path += ` C${x - width / 6} ${a} ${x + width / 6} ${b} ${x + width / 2} ${to}`;

        // The control points split X into thirds, so t is linear in score.
        const t = position - i + 0.5;
        if (t >= 0 && t <= 1) {
            const u = 1 - t;
            markerY = u ** 3 * from + 3 * u * t * (u * a + t * b) + t ** 3 * to;
        }
    }
    return { path: path + ' H360', markerY };
}

function showPerformance(profile, points) {
    const byId = id => document.getElementById(id);
    byId('comparisonText').classList.toggle('hidden', !profile);
    byId('firstGame').classList.toggle('hidden', !!profile);
    byId('distribution').classList.toggle('hidden', !profile);
    byId('historyHint').classList.toggle('hidden', !!profile);
    const rank = profile?.rank ?? 1;
    elements.rank.textContent = (profile?.tied ? 'Tied #' : '#') + rank + ' of ' + statsFor().history.length;
    if (!profile) return;

    const { bins, step, index, percentile, share, average, smooth } = profile;
    const max = bins.length * step - 1;
    const fraction = (points + 0.5) / (max + 1);
    const { path, markerY } = distributionShape(bins, fraction * bins.length, smooth);
    byId('distribution').classList.toggle('stepped', !smooth);
    byId('percentile').textContent = formatShare(percentile);
    byId('axisMax').textContent = max;
    byId('priorAverage').textContent = 'Prev avg ' + average.toFixed(2);
    byId('area').setAttribute('d', path + ' V80 H0 Z');
    byId('ridge').setAttribute('d', path);
    byId('belowWidth').setAttribute('width', 360 * fraction);
    byId('meanLine').style.left = (100 * (average + 0.5) / (max + 1)) + '%';
    byId('scoreLine').style.left = (100 * fraction) + '%';
    byId('scoreLine').style.setProperty('--height', (100 * markerY / 80) + '%');

    const low = index * step;
    const range = step === 1 ? String(low) : low + '\u2013' + (low + step - 1);
    byId('rangeLabel').textContent = range + ' pts \u00b7 ' + formatShare(share) + ' of games';
    byId('distribution').setAttribute('aria-label',
        `Score ${points}. ${bins[index]} of ${statsFor().history.length - 1} past games scored ${range} points.`);
}

function animateScore(points, percentile) {
    const arc = document.getElementById('percentileArc');
    elements.lastScore.classList.toggle('long-score', points >= 10000);
    const start = performance.now();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    function tick(now) {
        const progress = reducedMotion ? 1 : Math.min(1, Math.max(0, (now - start) / 480));
        const eased = 1 - (1 - progress) ** 3;
        elements.lastScore.textContent = Math.round(points * eased);
        arc.style.strokeDasharray = (100 * percentile * eased) + ' 100';
        if (progress < 1) scoreFrame = requestAnimationFrame(tick);
    }
    tick(start);
}

function saveScore(s, durationStr) {
    const entry = {
        score: s,
        duration: durationStr,
        date: new Date().toLocaleDateString(),
        timestamp: Date.now()
    };
    const active = sessionIds.filter(id => sessions.get(id).running);
    if (active.length) entry.sessions = active.join('');
    if (s > allTime.best) localStorage.setItem('snakeHighScore', s);
    for (const id of ['all', ...active]) {
        const stats = statsFor(id);
        stats.history.push(entry);
        stats.total += s;
        stats.best = Math.max(stats.best, s);
    }
    localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(allTime.history));
    return entry;
}

function getAverageScorePrecise(stats = statsFor()) {
    return stats.history.length ? stats.total / stats.history.length : 0;
}

function getProjectedAverageDelta(currentScore) {
    const stats = statsFor();
    return (stats.total + currentScore) / (stats.history.length + 1) - getAverageScorePrecise(stats);
}

function applyDeltaIndicator(el, delta) {
    const abs = Math.abs(delta).toFixed(2);
    const trend = abs === '0.00' ? 'neutral' : delta > 0 ? 'up' : 'down';
    el.classList.remove('delta-up', 'delta-down', 'delta-neutral');
    el.classList.add('delta-' + trend);
    el.textContent = (trend === 'up' ? '\u2191' : trend === 'down' ? '\u2193' : '') + abs;
}

function showRecords(visible) {
    elements.menu.classList.toggle('hidden', visible);
    elements.leaderboardContainer.classList.toggle('hidden', !visible);
    if (!visible) return;

    const current = gameState === STATE_DEAD ? allTime.history.at(-1) : null;
    document.getElementById('recordsSource').textContent = sourceName(selectedId);
    const topTen = [...statsFor().history].sort((a, b) => b.score - a.score || b.timestamp - a.timestamp).slice(0, 10);
    elements.emptyRecords.classList.toggle('hidden', topTen.length > 0);
    elements.leaderboardBody.replaceChildren();
    topTen.forEach((entry, index) => {
        const row = elements.leaderboardBody.insertRow();
        if (entry === current) row.classList.add('top-record');
        const medal = document.createElement('span');
        medal.textContent = index + 1;
        row.insertCell().append(medal);
        row.insertCell().textContent = entry.score;
        row.insertCell().textContent = entry.duration || '\u2014';
        row.insertCell().textContent = entry.date;
    });
}

function sourceName(id) {
    if (id === 'all') return 'All Time';
    const { name } = sessions.get(id);
    return name ? id + ' / ' + name : 'Session ' + id;
}

function updateSourceLabel() {
    elements.sessionSource.textContent = sourceName(selectedId);
    elements.resetBestBtn.title = selectedId === 'all' ? 'Reset all statistics' : 'Reset ' + sourceName(selectedId);
}

function renderSessions() {
    const slot = sessions.get(inspectedId);
    const stats = slot || allTime;
    for (const row of elements.sessionRows.children) {
        const id = row.dataset.id;
        const item = statsFor(id);
        row.setAttribute('aria-pressed', id === inspectedId);
        row.classList.toggle('selected-source', id === selectedId);
        row.classList.toggle('running', !!item.running);
        row.classList.toggle('paused', !!item.since && !item.running);
        row.setAttribute('aria-current', String(id === selectedId));
        row.querySelector('b').textContent = id === 'all' ? 'All Time' : item.name || 'Session ' + id;
        row.querySelector('small').textContent = id === selectedId ? 'In use' : id === 'all' ? 'Always on' :
            !item.since ? 'Not started' : item.running ? 'Running' : 'Paused';
        row.querySelector('.games').textContent = item.history.length;
        row.querySelector('.average').textContent = getAverageScorePrecise(item).toFixed(2);
        row.querySelector('.best').textContent = item.best;
    }
    const since = slot ? slot.since : allTime.history[0]?.timestamp;
    const firstDate = since ? new Date(since).toLocaleDateString() : !slot && allTime.history[0]?.date;
    document.getElementById('sessionSince').textContent = firstDate ? 'Since ' + firstDate : 'No games yet';
    const comparison = document.getElementById('sessionComparison');
    const baseline = getAverageScorePrecise(allTime);
    const compare = slot && stats.history.length && baseline > 0;
    const diff = compare ? (getAverageScorePrecise(stats) / baseline - 1) * 100 : 0;
    comparison.textContent = compare ? 'Avg ' + (diff > 0 ? '+' : '') + diff.toFixed(2) + '% vs All Time' :
        slot ? 'Independent counter' : 'Includes every game';
    comparison.classList.toggle('delta-down', diff < 0);
    const toggle = document.getElementById('sessionToggle');
    toggle.hidden = !slot;
    toggle.textContent = !slot?.since ? 'Start' : slot.running ? 'Pause' : 'Resume';
    document.getElementById('sessionRename').hidden = !slot;
    const reset = document.getElementById('sessionReset');
    reset.textContent = slot ? 'Reset ' + inspectedId : 'Reset all stats';
    reset.disabled = !!slot && !slot.since;
    const use = document.getElementById('sessionUse');
    use.disabled = inspectedId === selectedId || !!slot && !slot.running;
    use.textContent = inspectedId === selectedId ? 'In use' : 'Use ' + (slot ? inspectedId : 'All Time');
}

function openSessions() {
    inspectedId = selectedId;
    elements.menu.classList.add('hidden');
    elements.sessionsPanel.classList.remove('hidden');
    elements.resetBestBtn.disabled = true;
    renderSessions();
    elements.sessionRows.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
}

function closeSessions() {
    elements.sessionsPanel.classList.add('hidden');
    elements.menu.classList.remove('hidden');
    elements.resetBestBtn.disabled = false;
    elements.startBtn.focus({ preventScroll: true });
}

function refreshSource() {
    cancelAnimationFrame(scoreFrame);
    const { history } = statsFor();
    const last = allTime.history.at(-1);
    if (gameState === STATE_DEAD && last && history.at(-1) === last) {
        // Rebuild the comparison only if this round actually counted in the chosen session.
        const previous = history.slice(0, -1);
        const profile = performanceProfile(previous, last.score);
        const delta = getAverageScorePrecise() - (profile?.average ?? 0);
        updateStatsUI(score, delta);
        const isRecord = last.score > 0 && (!profile || (profile.rank === 1 && !profile.tied));
        renderResult(last, profile, delta, isRecord);
        animateScore(last.score, profile?.percentile ?? 0);
    } else {
        showHome();
        updateStatsUI(0, 0, false);
    }
}

function resetSession(id) {
    const slot = sessions.get(id);
    if (!slot?.since || !confirm('Reset ' + sourceName(id) + '? All Time and other sessions will be kept.')) return;
    Object.assign(slot, makeStats([]), { since: Date.now(), offset: allTime.history.length });
    persistSessions();
    if (selectedId === id) refreshSource();
    renderSessions();
}

function initSessions() {
    const template = document.getElementById('sessionRow');
    for (const id of ['all', ...sessionIds]) {
        const row = template.content.firstElementChild.cloneNode(true);
        row.dataset.id = id;
        row.querySelector('i').textContent = id === 'all' ? '∞' : id;
        row.addEventListener('click', () => {
            inspectedId = id;
            renderSessions();
        });
        elements.sessionRows.append(row);
    }
    elements.sessionsBtn.addEventListener('click', openSessions);
    document.getElementById('sessionBack').addEventListener('click', closeSessions);
    document.getElementById('sessionToggle').addEventListener('click', () => {
        const slot = sessions.get(inspectedId);
        if (!slot.since) {
            slot.since = Date.now();
            slot.offset = allTime.history.length;
        }
        slot.running = !slot.running;
        if (!slot.running && selectedId === inspectedId) {
            selectedId = 'all';
            refreshSource();
        }
        persistSessions();
        renderSessions();
    });
    document.getElementById('sessionRename').addEventListener('click', () => {
        const slot = sessions.get(inspectedId);
        const name = prompt('Name for session ' + inspectedId + ' (18 characters)', slot.name);
        if (name === null) return;
        slot.name = Array.from(name.trim()).slice(0, 18).join('');
        persistSessions();
        updateSourceLabel();
        renderSessions();
    });
    document.getElementById('sessionReset').addEventListener('click', () => {
        if (inspectedId === 'all') resetAllStats();
        else resetSession(inspectedId);
    });
    document.getElementById('sessionUse').addEventListener('click', () => {
        selectedId = inspectedId;
        persistSessions();
        closeSessions();
        refreshSource();
    });
}

function setControls(scheme) {
    controlScheme = scheme;
    elements.schemeSelect.value = scheme;
    elements.schemeSelectMobile.value = scheme;
    elements.joystickZone.classList.toggle('hidden', scheme !== 'joystick');
    elements.splitZone.classList.toggle('hidden', scheme !== 'split');
}

function initMobileControls() {
    if (window.innerWidth <= 950 && controlScheme === 'keyboard') setControls('split');
    else setControls(controlScheme);
    for (const select of [elements.schemeSelect, elements.schemeSelectMobile]) {
        select.addEventListener('change', () => setControls(select.value));
    }

    let touchStart = null;
    document.addEventListener('touchstart', e => {
        if (controlScheme !== 'swipe' || e.target.closest('button, select') || e.touches.length !== 1) {
            touchStart = null;
            return;
        }
        touchStart = e.touches[0];
    }, { passive: true });

    document.addEventListener('touchend', e => {
        if (!touchStart || controlScheme !== 'swipe') return;
        const dx = e.changedTouches[0].clientX - touchStart.clientX;
        const dy = e.changedTouches[0].clientY - touchStart.clientY;
        touchStart = null;
        if (Math.max(Math.abs(dx), Math.abs(dy)) > 25) turn(dx, dy);
    }, { passive: true });

    function turn(dx, dy) {
        if (Math.abs(dx) > Math.abs(dy)) handleInput(dx > 0 ? 'Right' : 'Left');
        else handleInput(dy > 0 ? 'Down' : 'Up');
    }

    const { joystickBase, joystickStick } = elements;
    joystickBase.addEventListener('pointerdown', e => {
        if (!e.isPrimary || isPaused || gameState !== STATE_PLAYING) return;
        joystickBase.setPointerCapture(e.pointerId);
        updateJoystick(e);
    });
    joystickBase.addEventListener('pointermove', e => {
        if (joystickBase.hasPointerCapture(e.pointerId)) updateJoystick(e);
    });
    joystickBase.addEventListener('lostpointercapture', () => {
        joystickStick.style.transform = '';
    });

    function updateJoystick(e) {
        const rect = joystickBase.getBoundingClientRect();
        const dx = e.clientX - (rect.left + rect.width / 2);
        const dy = e.clientY - (rect.top + rect.height / 2);
        const distance = Math.hypot(dx, dy);
        const radius = (rect.width - joystickStick.offsetWidth) / 2;
        const scale = Math.min(1, radius / (distance || 1));
        joystickStick.style.transform = `translate(-50%, -50%) translate(${dx * scale}px, ${dy * scale}px)`;
        if (distance > 15) turn(dx, dy);
    }

    document.querySelectorAll('.ctrl-btn').forEach(btn => {
        const dir = btn.dataset.dir[0].toUpperCase() + btn.dataset.dir.slice(1);
        btn.addEventListener('pointerdown', e => {
            e.preventDefault();
            handleInput(dir, 'button');
            btn.setPointerCapture(e.pointerId);
            btn.classList.add('pressed');
        });
        // Pointer capture ends on release or cancellation, even outside the key.
        btn.addEventListener('lostpointercapture', () => btn.classList.remove('pressed'));
        btn.addEventListener('click', e => {
            if (e.detail === 0 && !e.pointerType) handleInput(dir, 'button');
        });
    });
}

function handleInput(dirStr, source = controlScheme) {
    if (gameState !== STATE_PLAYING || isPaused) return;
    const last = inputQueue.at(-1) || direction;
    const next = {
        Up: { x: 0, y: -1 }, Down: { x: 0, y: 1 },
        Left: { x: -1, y: 0 }, Right: { x: 1, y: 0 }
    }[dirStr];
    const canTurn = last.x * next.x + last.y * next.y === 0;
    if (canTurn) {
        inputQueue.push(next);
        if (inputQueue.length > 5) inputQueue.shift();
    }

    // Buttons acknowledge contact. Continuous gestures only acknowledge new turns.
    if (source === 'button' || (canTurn && source !== 'keyboard')) {
        navigator.vibrate?.(10);
        audio.playClick();
    }
}

function pauseGame() {
    if (gameState !== STATE_PLAYING) return;
    clearInterval(resumeTimer);
    resumeTimer = null;
    isPaused = true;
    elements.pauseScreen.classList.remove('hidden');
    elements.pauseMenu.classList.remove('hidden');
    elements.countdown.textContent = '';
    elements.pauseBtnMobile.disabled = false;
    elements.pauseBtnMobile.title = 'Resume';
    elements.pauseBtnMobile.setAttribute('aria-label', 'Resume');
}

function togglePause() {
    if (gameState !== STATE_PLAYING || resumeTimer !== null) return;
    if (!isPaused) return pauseGame();

    elements.pauseMenu.classList.add('hidden');
    elements.pauseBtnMobile.disabled = true;
    let seconds = 3;
    elements.countdown.textContent = seconds;
    resumeTimer = setInterval(() => {
        seconds--;
        if (seconds > 0) {
            elements.countdown.textContent = seconds;
            return;
        }
        clearInterval(resumeTimer);
        resumeTimer = null;
        elements.countdown.textContent = '';
        elements.pauseScreen.classList.add('hidden');
        elements.pauseBtnMobile.disabled = false;
        elements.pauseBtnMobile.title = 'Pause';
        elements.pauseBtnMobile.setAttribute('aria-label', 'Pause');
        lastRenderTime = performance.now();
        isPaused = false;
    }, 1000);
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseGame();
});

document.addEventListener('keydown', e => {
    if (e.target.matches('select') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (!elements.sessionsPanel.classList.contains('hidden')) {
        if (e.code === 'Escape') closeSessions();
        return;
    }
    if (recap && ['Escape', 'Space', 'Enter'].includes(e.code)) {
        e.preventDefault();
        if (!e.repeat) showResults();
        return;
    }
    if (e.code === 'Escape' && !elements.leaderboardContainer.classList.contains('hidden')) {
        showRecords(false);
        return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP' || e.code === 'Space') {
        if (e.code === 'Space' && e.target.matches('button') && !e.target.disabled) return;
        e.preventDefault();
        if (e.repeat) return;
        if (gameState === STATE_PLAYING) togglePause();
        else if (e.code === 'Space' && !elements.menu.classList.contains('hidden')) startGame();
        return;
    }
    const keyMap = {
        ArrowUp: 'Up', KeyW: 'Up',
        ArrowDown: 'Down', KeyS: 'Down',
        ArrowLeft: 'Left', KeyA: 'Left',
        ArrowRight: 'Right', KeyD: 'Right'
    };
    if (keyMap[e.code]) {
        handleInput(keyMap[e.code]);
        e.preventDefault();
    }
});

function resetAllStats() {
    if (gameState === STATE_PLAYING || !confirm('Delete ALL games, records and all three sessions? This cannot be undone.')) return;
    cancelAnimationFrame(scoreFrame);
    gameState = STATE_START;
    Object.assign(allTime, makeStats([]));
    localStorage.removeItem(STORAGE_KEY_SESSIONS);
    loadSessions();
    if (!elements.sessionsPanel.classList.contains('hidden')) closeSessions();
    score = 0;
    foodsEaten = 0;
    sessionElapsedMs = 0;
    localStorage.removeItem('snakeHighScore');
    localStorage.removeItem(STORAGE_KEY_HISTORY);
    updateStatsUI(0);
    showHome();
}

elements.pauseBtnMobile.addEventListener('click', togglePause);
elements.resumeBtn.addEventListener('click', togglePause);
elements.recordsBtn.addEventListener('click', () => showRecords(true));
elements.backBtn.addEventListener('click', () => showRecords(false));
elements.resetBestBtn.addEventListener('click', () => {
    if (selectedId === 'all') resetAllStats();
    else resetSession(selectedId);
});
elements.skipMap.addEventListener('click', showResults);
elements.startBtn.addEventListener('click', startGame);
init();

if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
        const workerURL = new URL('./sw.js', document.baseURI).href;
        let controller = navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            const previous = controller;
            controller = navigator.serviceWorker.controller;
            // A first install or a switch from the legacy versioned URL already has the new page.
            if (!previous || !controller) return;
            if (previous.scriptURL !== workerURL && controller.scriptURL === workerURL) return;
            if (gameState === STATE_START && !elements.menu.classList.contains('hidden')) {
                location.reload();
            } else {
                elements.updateBtn.classList.remove('hidden');
            }
        });
        elements.updateBtn.addEventListener('click', () => location.reload());
        try {
            const registration = await navigator.serviceWorker.register(workerURL, { updateViaCache: 'none' });
            const check = () => {
                if (!document.hidden && navigator.onLine) registration.update().catch(error => console.warn('Update check failed', error));
            };
            document.addEventListener('visibilitychange', check);
            window.addEventListener('online', check);
            setInterval(check, 300000);
        } catch (error) {
            console.warn('Offline support unavailable', error);
        }
    });
}
