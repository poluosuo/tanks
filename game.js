// 坦克大战 - 单人模式 MVP
// 控制：WASD 移动，Enter 开火，P 暂停

(function () {
  "use strict";

  // ========== 常量 ==========
  const TILE = 28;            // 单块瓦片像素
  const COLS = 26;            // 地图列数（每格一个瓦片）
  const ROWS = 26;            // 地图行数
  const WIDTH = TILE * COLS;  // 728
  const HEIGHT = TILE * ROWS; // 728

  const DIR = { UP: 0, RIGHT: 1, DOWN: 2, LEFT: 3 };
  const DIR_VEC = [
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 }
  ];

  // 地图瓦片类型
  const T = {
    EMPTY: 0,
    BRICK: 1,  // 砖墙（可被摧毁）
    STEEL: 2,  // 钢墙（不可摧毁）
    BASE:  3,  // 基地
    BASE_DEAD: 4,
  };

  // ========== 状态 ==========
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;

  const stageEl = document.getElementById("stage");
  const enemiesEl = document.getElementById("enemies");
  const livesEl = document.getElementById("lives");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayText = document.getElementById("overlay-text");
  const btnRetry = document.getElementById("btn-retry");

  let keys = Object.create(null);
  let map = [];
  let player = null;
  let enemies = [];
  let bullets = [];
  let explosions = [];
  let baseAlive = true;
  let baseImage = new Image();
  baseImage.src = "base.jpg";
  let baseImageLoaded = false;
  baseImage.addEventListener("load", () => { baseImageLoaded = true; });
  baseImage.addEventListener("error", () => { baseImageLoaded = false; });
  let enemyQueue = 0;      // 剩余待生成敌人数
  let enemiesAlive = 0;
  let stage = 1;
  let lives = 3;
  let lastEnemySpawn = 0;
  let state = "play";      // play | paused | over
  let lastTs = 0;

  // ========== 工具 ==========
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  // ========== 地图生成 ==========
  function buildMap() {
    const m = [];
    for (let y = 0; y < ROWS; y++) {
      m[y] = [];
      for (let x = 0; x < COLS; x++) m[y][x] = T.EMPTY;
    }

    // 在周围区域散布一些砖墙与钢墙（手工样式，非严格对称）
    const brickBlocks = [
      // 左侧保护墙
      { x: 2, y: 4, w: 2, h: 4 },
      { x: 2, y: 11, w: 2, h: 3 },
      { x: 2, y: 18, w: 2, h: 4 },
      // 右侧
      { x: 22, y: 4, w: 2, h: 4 },
      { x: 22, y: 11, w: 2, h: 3 },
      { x: 22, y: 18, w: 2, h: 4 },
      // 中部若干障碍
      { x: 6, y: 6, w: 3, h: 2 },
      { x: 17, y: 6, w: 3, h: 2 },
      { x: 11, y: 8, w: 4, h: 2 },
      { x: 6, y: 12, w: 4, h: 2 },
      { x: 16, y: 12, w: 4, h: 2 },
      { x: 11, y: 14, w: 4, h: 2 },
      { x: 6, y: 18, w: 3, h: 2 },
      { x: 17, y: 18, w: 3, h: 2 },
    ];
    for (const b of brickBlocks) fillRect(m, b.x, b.y, b.w, b.h, T.BRICK);

    // 钢墙（不可摧毁）
    const steelBlocks = [
      { x: 9, y: 4, w: 2, h: 1 },
      { x: 15, y: 4, w: 2, h: 1 },
      { x: 9, y: 20, w: 2, h: 1 },
      { x: 15, y: 20, w: 2, h: 1 },
      { x: 12, y: 11, w: 2, h: 2 },
    ];
    for (const b of steelBlocks) fillRect(m, b.x, b.y, b.w, b.h, T.STEEL);

    // 基地位于下方中央 (11..14, 22..25) = 4x4 瓦片（16 格）
    for (let yy = 22; yy <= 25; yy++) {
      for (let xx = 11; xx <= 14; xx++) {
        m[yy][xx] = T.BASE;
      }
    }

    // 基地周围的保护墙：顶部一行 + 左右两侧（钢墙，不可被摧毁）
    const protection = [];
    for (let x = 10; x <= 15; x++) protection.push([x, 21]); // 顶盖
    protection.push([10, 22]); protection.push([15, 22]);
    protection.push([10, 23]); protection.push([15, 23]);
    protection.push([10, 24]); protection.push([15, 24]);
    protection.push([10, 25]); protection.push([15, 25]);
    for (const [x, y] of protection) {
      if (m[y] && m[y][x] !== undefined) m[y][x] = T.STEEL;
    }

    return m;
  }
  function fillRect(m, x, y, w, h, t) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        if (yy >= 0 && yy < ROWS && xx >= 0 && xx < COLS) m[yy][xx] = t;
      }
    }
  }

  // ========== 实体 ==========
  function makeTank(x, y, dir, team) {
    // x, y 为左上角像素坐标
    return {
      x, y,
      w: TILE * 2 - 4,   // 2 瓦片大小略小一点更舒服
      h: TILE * 2 - 4,
      dir,
      team,              // 'player' | 'enemy'
      speed: team === "player" ? 90 : 60, // 像素/秒
      cooldown: 0,
      fireInterval: team === "player" ? 0.45 : 1.1,
      aiTimer: 0,
      aiDir: dir,
      hp: 1,
      spawning: team === "enemy" ? 1.0 : 0, // 敌人生成闪烁保护时间
    };
  }

  function startStage(s) {
    map = buildMap();
    bullets = [];
    explosions = [];
    baseAlive = true;
    stage = s;
    enemyQueue = 8 + stage * 2;       // 每关敌人数量
    enemiesAlive = 0;
    enemies = [];
    lastEnemySpawn = 0;

    // 玩家在基地左侧（基地占 4x4，保护墙在顶行）
    const px = 7 * TILE;
    const py = 22 * TILE;
    player = makeTank(px, py, DIR.UP, "player");

    updateHud();
    state = "play";
    hideOverlay();
  }

  function updateHud() {
    stageEl.textContent = String(stage);
    enemiesEl.textContent = String(enemyQueue + enemies.length);
    livesEl.textContent = String(lives);
  }

  // ========== 碰撞 ==========
  function tileAt(x, y) {
    const cx = Math.floor(x / TILE);
    const cy = Math.floor(y / TILE);
    if (cx < 0 || cx >= COLS || cy < 0 || cy >= ROWS) return T.STEEL; // 边界当墙
    return map[cy][cx];
  }
  function tankHitsWall(tank, nx, ny) {
    // 检查 tank 占据的瓦片是否为不可通过的格子
    const rect = { x: nx, y: ny, w: tank.w, h: tank.h };
    const x0 = Math.floor(rect.x / TILE);
    const y0 = Math.floor(rect.y / TILE);
    const x1 = Math.floor((rect.x + rect.w - 0.01) / TILE);
    const y1 = Math.floor((rect.y + rect.h - 0.01) / TILE);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = (x < 0 || x >= COLS || y < 0 || y >= ROWS) ? T.STEEL : map[y][x];
        if (t === T.BRICK || t === T.STEEL || t === T.BASE || t === T.BASE_DEAD) return true;
      }
    }
    return false;
  }
  function tankHitsTank(a, nx, ny, others) {
    const rectA = { x: nx, y: ny, w: a.w, h: a.h };
    for (const b of others) {
      if (b === a || b.dead) continue;
      if (rectsOverlap(rectA, b)) return true;
    }
    return false;
  }

  // ========== 子弹 ==========
  function fire(tank) {
    if (tank.cooldown > 0) return;
    tank.cooldown = tank.fireInterval;
    const v = DIR_VEC[tank.dir];
    const bw = 6, bh = 6;
    let bx = tank.x + tank.w / 2 - bw / 2 + v.x * (tank.w / 2 + 2);
    let by = tank.y + tank.h / 2 - bh / 2 + v.y * (tank.h / 2 + 2);
    bullets.push({
      x: bx, y: by, w: bw, h: bh,
      vx: v.x * 260, vy: v.y * 260,
      team: tank.team,
      life: 2.5,
    });
  }

  function hitTileWithBullet(b) {
    const xs = [b.x + 0.1, b.x + b.w - 0.1];
    const ys = [b.y + 0.1, b.y + b.h - 0.1];
    let hit = false;
    for (const px of xs) {
      for (const py of ys) {
        const cx = Math.floor(px / TILE);
        const cy = Math.floor(py / TILE);
        if (cx < 0 || cx >= COLS || cy < 0 || cy >= ROWS) { hit = true; continue; }
        const t = map[cy][cx];
        if (t === T.BRICK) {
          map[cy][cx] = T.EMPTY;
          hit = true;
          spawnExplosion(cx * TILE + TILE / 2, cy * TILE + TILE / 2, 0.3, "small");
        } else if (t === T.STEEL) {
          hit = true;
          spawnExplosion(cx * TILE + TILE / 2, cy * TILE + TILE / 2, 0.25, "small");
        } else if (t === T.BASE) {
          map[cy][cx] = T.BASE_DEAD;
          baseAlive = false;
          spawnExplosion(cx * TILE + TILE / 2, cy * TILE + TILE / 2, 1.2, "big");
          hit = true;
        }
      }
    }
    return hit;
  }

  function spawnExplosion(x, y, dur, kind) {
    explosions.push({ x, y, t: 0, dur, kind });
  }

  // ========== 敌人生成 ==========
  function maybeSpawnEnemy(dt) {
    lastEnemySpawn += dt;
    // 控制敌人数量：场上最多 4 只
    const maxOnField = 4;
    if (enemies.length >= maxOnField) return;
    if (enemyQueue <= 0) return;
    if (lastEnemySpawn < 2.0) return;
    lastEnemySpawn = 0;

    const spots = [
      { x: 0, y: 0 },
      { x: 12, y: 0 },
      { x: 24, y: 0 },
    ];
    // 找一个不与现有坦克重叠的出生点
    for (let i = 0; i < spots.length; i++) {
      const s = spots[(Math.random() * spots.length) | 0];
      const px = s.x * TILE;
      const py = s.y * TILE;
      const fake = { x: px, y: py, w: TILE * 2 - 4, h: TILE * 2 - 4 };
      const blocked = enemies.some(e => rectsOverlap(fake, e)) ||
                      (player && rectsOverlap(fake, player));
      if (!blocked) {
        enemies.push(makeTank(px, py, DIR.DOWN, "enemy"));
        enemyQueue--;
        return;
      }
    }
  }

  // ========== AI ==========
  function updateEnemyAI(e, dt) {
    if (e.spawning > 0) { e.spawning -= dt; return; }
    e.aiTimer -= dt;
    if (e.aiTimer <= 0) {
      e.aiTimer = 0.6 + Math.random() * 1.2;
      // 60% 朝下或朝向玩家/基地方向，40% 随机
      if (Math.random() < 0.6) {
        // 选择一个朝向目标的方向
        const target = Math.random() < 0.5 ? player : { x: 12.5 * TILE, y: 23 * TILE };
        const dx = target.x - e.x;
        const dy = target.y - e.y;
        if (Math.abs(dx) > Math.abs(dy)) e.aiDir = dx > 0 ? DIR.RIGHT : DIR.LEFT;
        else e.aiDir = dy > 0 ? DIR.DOWN : DIR.UP;
      } else {
        e.aiDir = (Math.random() * 4) | 0;
      }
    }

    // 尝试朝 aiDir 前进，如果被挡则尝试其他方向
    e.dir = e.aiDir;
    const v = DIR_VEC[e.dir];
    const nx = e.x + v.x * e.speed * dt;
    const ny = e.y + v.y * e.speed * dt;
    if (!tankHitsWall(e, nx, ny) && !tankHitsTank(e, nx, ny, [player, ...enemies])) {
      e.x = nx; e.y = ny;
    } else {
      // 卡住时重新规划
      e.aiTimer = 0;
    }

    // 随机开火
    if (Math.random() < 0.015) fire(e);
  }

  // ========== 更新 ==========
  function update(dt) {
    if (state !== "play") return;

    // 玩家输入
    if (player) {
      let wantDir = -1;
      if (keys["w"] || keys["arrowup"]) wantDir = DIR.UP;
      else if (keys["s"] || keys["arrowdown"]) wantDir = DIR.DOWN;
      else if (keys["a"] || keys["arrowleft"]) wantDir = DIR.LEFT;
      else if (keys["d"] || keys["arrowright"]) wantDir = DIR.RIGHT;

      if (wantDir !== -1) {
        player.dir = wantDir;
        const v = DIR_VEC[wantDir];
        const nx = player.x + v.x * player.speed * dt;
        const ny = player.y + v.y * player.speed * dt;
        if (!tankHitsWall(player, nx, ny) && !tankHitsTank(player, nx, ny, enemies)) {
          player.x = nx; player.y = ny;
        }
      }

      if (keys["enter"] || keys[" "]) fire(player);

      player.cooldown = Math.max(0, player.cooldown - dt);
    }

    // 敌人
    for (const e of enemies) {
      updateEnemyAI(e, dt);
      e.cooldown = Math.max(0, e.cooldown - dt);
    }

    // 子弹
    for (const b of bullets) {
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < 0 || b.x > WIDTH || b.y < 0 || b.y > HEIGHT) b.life = 0;
      // 撞墙
      if (hitTileWithBullet(b)) b.life = 0;
      // 撞坦克
      if (b.life > 0) {
        const targets = b.team === "player" ? enemies : [player];
        for (const t of targets) {
          if (!t || t.dead || t.spawning > 0) continue;
          if (rectsOverlap(b, t)) {
            t.hp -= 1;
            if (t.hp <= 0) {
              t.dead = true;
              spawnExplosion(t.x + t.w / 2, t.y + t.h / 2, 0.8, "big");
            } else {
              spawnExplosion(t.x + t.w / 2, t.y + t.h / 2, 0.3, "small");
            }
            b.life = 0;
            break;
          }
        }
      }
      // 子弹互撞
      for (const b2 of bullets) {
        if (b2 === b || b2.life <= 0 || b.life <= 0) continue;
        if (b2.team !== b.team && rectsOverlap(b, b2)) {
          b.life = 0; b2.life = 0;
          spawnExplosion(b.x, b.y, 0.2, "small");
        }
      }
    }

    // 清理
    bullets = bullets.filter(b => b.life > 0);
    enemies = enemies.filter(e => !e.dead);

    // 爆炸动画
    for (const ex of explosions) ex.t += dt;
    explosions = explosions.filter(ex => ex.t < ex.dur);

    // 生成敌人
    maybeSpawnEnemy(dt);

    // 胜负判定
    if (!baseAlive) return gameOver(false, "基地被摧毁！");
    if (player && player.dead) {
      lives--;
      if (lives <= 0) return gameOver(false, "你被击毁了！");
      // 重生
      player = makeTank(7 * TILE, 22 * TILE, DIR.UP, "player");
      player.spawning = 1.0;
    }
    if (enemyQueue === 0 && enemies.length === 0) {
      return gameOver(true, `第 ${stage} 关通过！`);
    }

    updateHud();
  }

  function gameOver(win, text) {
    state = "over";
    overlayTitle.textContent = win ? "胜利" : "游戏结束";
    overlayText.textContent = text;
    overlay.classList.remove("hidden");
  }
  function hideOverlay() {
    overlay.classList.add("hidden");
  }

  // ========== 渲染 ==========
  function render() {
    // 背景
    ctx.fillStyle = "#0e1210";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // 网格淡纹理（可选）
    ctx.strokeStyle = "rgba(245,230,200,0.04)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= COLS; x++) {
      ctx.beginPath(); ctx.moveTo(x * TILE + 0.5, 0); ctx.lineTo(x * TILE + 0.5, HEIGHT); ctx.stroke();
    }
    for (let y = 0; y <= ROWS; y++) {
      ctx.beginPath(); ctx.moveTo(0, y * TILE + 0.5); ctx.lineTo(WIDTH, y * TILE + 0.5); ctx.stroke();
    }

    // 瓦片
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = map[y][x];
        if (t === T.EMPTY) continue;
        const px = x * TILE, py = y * TILE;
        if (t === T.BRICK) drawBrick(px, py);
        else if (t === T.STEEL) drawSteel(px, py);
        else if (t === T.BASE) drawBase(px, py, true);
        else if (t === T.BASE_DEAD) drawBase(px, py, false);
      }
    }

    // 玩家
    if (player && !player.dead) drawTank(player, "#f5e6c8", "#c9b27a");

    // 敌人
    for (const e of enemies) {
      if (e.spawning > 0 && Math.floor(e.spawning * 10) % 2 === 0) {
        // 闪烁保护
      } else {
        drawTank(e, "#e05454", "#8a2a2a");
      }
    }

    // 子弹
    ctx.fillStyle = "#fff4c9";
    for (const b of bullets) {
      ctx.fillRect(b.x, b.y, b.w, b.h);
    }

    // 爆炸
    for (const ex of explosions) {
      const p = ex.t / ex.dur;
      const r = (ex.kind === "big" ? 34 : 14) * (0.4 + p * 1.2);
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = ex.kind === "big" ? "#ffb04d" : "#ffe49a";
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 暂停遮罩
    if (state === "paused") {
      ctx.fillStyle = "rgba(11,15,10,0.65)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.fillStyle = "#f5e6c8";
      ctx.font = "bold 40px Impact, Arial Black, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("PAUSED", WIDTH / 2, HEIGHT / 2);
    }
  }

  function drawBrick(x, y) {
    ctx.fillStyle = "#8a4a22";
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = "#a95a2a";
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const bx = x + j * (TILE / 2) + 1;
        const by = y + i * (TILE / 2) + 1;
        ctx.fillRect(bx, by, TILE / 2 - 2, TILE / 2 - 2);
      }
    }
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
  }
  function drawSteel(x, y) {
    // 金色闪光钢墙：时间基的金属光泽闪烁
    const time = performance.now() / 1000;
    // 主色（金色基础）
    const goldBase = "#c9a227";
    const goldLight = "#f4d06f";
    const goldDark = "#7d5a1a";
    const goldHighlight = "#fff4c4";

    ctx.fillStyle = goldDark;
    ctx.fillRect(x, y, TILE, TILE);

    // 金色主体
    const grad = ctx.createLinearGradient(x, y, x + TILE, y + TILE);
    grad.addColorStop(0, goldLight);
    grad.addColorStop(0.5, goldBase);
    grad.addColorStop(1, goldDark);
    ctx.fillStyle = grad;
    ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);

    // 斜向条纹（增强金属质感）
    ctx.fillStyle = "rgba(255, 244, 196, 0.35)";
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 3, y + 3, TILE - 6, TILE - 6);
    ctx.clip();
    for (let i = -TILE; i < TILE * 2; i += 6) {
      ctx.fillRect(x + i, y, 2, TILE);
    }
    ctx.restore();

    // 边框
    ctx.strokeStyle = goldDark;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);

    // 高光闪烁（正弦波，0~1 之间循环）
    const shimmer = (Math.sin(time * 3 + (x + y) * 0.02) + 1) / 2;
    const shimmerAlpha = 0.15 + shimmer * 0.55;
    ctx.fillStyle = `rgba(255, 244, 196, ${shimmerAlpha.toFixed(3)})`;
    // 用一条对角线带作为高光扫过的感觉
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, y + 2, TILE - 4, TILE - 4);
    ctx.clip();
    const shimmerOffset = Math.sin(time * 2) * 8;
    ctx.fillRect(x - 6 + shimmerOffset, y + 2, 4, TILE - 4);
    ctx.fillRect(x + TILE - 2 + shimmerOffset, y + 2, 4, TILE - 4);
    ctx.restore();

    // 四角小铆钉（强化钢铁感）
    ctx.fillStyle = goldHighlight;
    ctx.beginPath();
    ctx.arc(x + 4, y + 4, 2, 0, Math.PI * 2);
    ctx.arc(x + TILE - 4, y + 4, 2, 0, Math.PI * 2);
    ctx.arc(x + 4, y + TILE - 4, 2, 0, Math.PI * 2);
    ctx.arc(x + TILE - 4, y + TILE - 4, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  function drawBase(x, y, alive) {
    // 基地为 4x4 瓦片区域，只在左上角那格触发整张图的绘制，避免重复 16 次
    const tileCX = Math.floor(x / TILE);
    const tileCY = Math.floor(y / TILE);
    const topIsBase = tileCY > 0 && map[tileCY - 1][tileCX] === T.BASE;
    const leftIsBase = tileCX > 0 && map[tileCY][tileCX - 1] === T.BASE;
    const isTopLeft = !topIsBase && !leftIsBase;

    if (!isTopLeft) return;

    if (alive) {
      if (baseImageLoaded) {
        // 把 base.jpg 覆盖到 4x4 瓦片上
        ctx.drawImage(baseImage, x, y, TILE * 4, TILE * 4);
      } else {
        // 图片尚未加载 / 找不到时的回退样式
        ctx.fillStyle = "#f5e6c8";
        ctx.fillRect(x, y, TILE * 4, TILE * 4);
        ctx.fillStyle = "#1b4332";
        ctx.fillRect(x + 8, y + 8, TILE * 4 - 16, TILE * 4 - 16);
        ctx.fillStyle = "#52b788";
        ctx.fillRect(x + TILE * 2 - 3, y + 18, 6, TILE * 4 - 36);
        ctx.fillRect(x + 18, y + TILE * 2 - 3, TILE * 4 - 36, 6);
      }
    } else {
      // 被摧毁
      ctx.fillStyle = "#3a1b10";
      ctx.fillRect(x, y, TILE * 4, TILE * 4);
      ctx.fillStyle = "#111";
      ctx.fillRect(x + 16, y + 16, TILE * 4 - 32, TILE * 4 - 32);
      ctx.strokeStyle = "#7a2a10";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 10, y + 10);
      ctx.lineTo(x + TILE * 4 - 10, y + TILE * 4 - 10);
      ctx.moveTo(x + TILE * 4 - 10, y + 10);
      ctx.lineTo(x + 10, y + TILE * 4 - 10);
      ctx.stroke();
    }
  }
  function drawTank(t, body, accent) {
    ctx.save();
    ctx.translate(t.x + t.w / 2, t.y + t.h / 2);
    // 方向
    const angle = [0, Math.PI / 2, Math.PI, -Math.PI / 2][t.dir];
    ctx.rotate(angle);
    // 履带
    ctx.fillStyle = "#1f2b1c";
    ctx.fillRect(-t.w / 2, -t.h / 2, t.w, t.h);
    ctx.fillStyle = "#2f4530";
    for (let i = -2; i <= 2; i++) {
      ctx.fillRect(-t.w / 2 + 2, i * (t.h / 6) - 2, t.w - 4, 3);
    }
    // 车身
    ctx.fillStyle = body;
    ctx.fillRect(-t.w / 2 + 4, -t.h / 2 + 4, t.w - 8, t.h - 8);
    // 炮塔
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, 0, t.w / 4, 0, Math.PI * 2);
    ctx.fill();
    // 炮管
    ctx.fillStyle = "#111";
    ctx.fillRect(-2, -t.h / 2 - 2, 4, t.h / 2);
    ctx.restore();
  }

  // ========== 主循环 ==========
  function loop(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // ========== 输入 ==========
  window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "enter", " ", "p"].includes(k)) {
      e.preventDefault();
    }
    if (k === "p") {
      if (state === "play") state = "paused";
      else if (state === "paused") state = "play";
      return;
    }
    keys[k] = true;
  });
  window.addEventListener("keyup", (e) => {
    const k = e.key.toLowerCase();
    keys[k] = false;
  });

  btnRetry.addEventListener("click", () => {
    lives = 3;
    stage = 1;
    startStage(1);
  });

  // ========== 移动端 / 触摸操作 + 动态画面尺寸 ==========
  (function setupMobile() {
    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    const isMobileUA = /iPhone|iPad|iPod|Android|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    const isMobile = isTouch || isMobileUA;

    // ---- 动态设置游戏画面正方形尺寸 ----
    // 关键点：用 visualViewport.height 而不是 window.innerHeight，
    // 因为后者在 iOS Safari / 鸿蒙浏览器里会包含底部地址栏那部分不可见区。
    function setGameSize() {
      const canvas = document.getElementById("game");
      const hud = document.querySelector(".hud");
      if (!canvas) return;

      // HUD 高度：若存在用实际高度，否则估 36px
      const hudH = hud ? hud.getBoundingClientRect().height : 36;

      // 可视高度：优先用 visualViewport.height（排除浏览器 UI 的真实可见区）
      const vvh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
      const viewW = (window.visualViewport && window.visualViewport.width) || window.innerWidth;

      // 额外安全空白：给浏览器底部栏/圆角/安全区留 120px（约 4.3 层瓦片）
      const SAFETY_BOTTOM_PX = 120;

      const availableH = Math.max(vvh - hudH - SAFETY_BOTTOM_PX, 220);
      const availableW = Math.max(viewW - 24, 220);

      // 取宽高中较小值，保证正方形完整可见；且不超过 728
      let size = Math.floor(Math.min(availableW, availableH));
      if (size > 728) size = 728;

      const root = document.documentElement;
      root.style.setProperty("--game-size", size + "px");
      root.style.setProperty("--game-size-w", size + "px");
    }

    setGameSize();
    window.addEventListener("resize", setGameSize);
    window.addEventListener("orientationchange", () => {
      setTimeout(setGameSize, 100);
      setTimeout(setGameSize, 300);
      setTimeout(setGameSize, 700);
    });
    window.addEventListener("load", setGameSize);
    // visualViewport 变化时（例如地址栏收起/展开，或弹出键盘后收起）
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", setGameSize);
      window.visualViewport.addEventListener("scroll", setGameSize);
    }

    if (!isMobile) return;

    const touchEl = document.getElementById("touch-controls");
    if (touchEl) touchEl.setAttribute("aria-hidden", "false");

    const setKey = (key, down) => {
      if (!key) return;
      if (key === "arrowup") {
        keys["w"] = down;
        keys["arrowup"] = down;
      } else if (key === "arrowdown") {
        keys["s"] = down;
        keys["arrowdown"] = down;
      } else if (key === "arrowleft") {
        keys["a"] = down;
        keys["arrowleft"] = down;
      } else if (key === "arrowright") {
        keys["d"] = down;
        keys["arrowright"] = down;
      } else if (key === "enter") {
        keys["enter"] = down;
      }
    };

    const bindHold = (btn) => {
      if (!btn) return;
      const key = btn.getAttribute("data-key");
      const on = (ev) => {
        ev.preventDefault();
        setKey(key, true);
        btn.classList.add("active");
      };
      const off = (ev) => {
        ev.preventDefault();
        setKey(key, false);
        btn.classList.remove("active");
      };
      btn.addEventListener("touchstart", on, { passive: false });
      btn.addEventListener("touchend", off, { passive: false });
      btn.addEventListener("touchcancel", off, { passive: false });
      btn.addEventListener("mousedown", on);
      btn.addEventListener("mouseup", off);
      btn.addEventListener("mouseleave", off);
    };

    document.querySelectorAll(".dbtn").forEach(bindHold);
    bindHold(document.getElementById("btn-fire"));

    // 阻止触摸画布时页面滚动
    const canvas = document.getElementById("game");
    if (canvas) {
      canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
      canvas.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
    }

    // ---- 横屏提示与强制横屏 ----
    const rotateHint = document.getElementById("rotate-hint");
    const btnFs = document.getElementById("btn-fullscreen");

    const showRotateHint = () => {
      if (!rotateHint) return;
      // 只要是竖屏 (h > w) 就提示
      if (window.innerHeight > window.innerWidth) {
        rotateHint.style.display = "flex";
      } else {
        rotateHint.style.display = "none";
      }
    };

    const tryLandscape = () => {
      const root = document.documentElement;
      const reqFS = root.requestFullscreen || root.webkitRequestFullscreen;
      if (reqFS) {
        reqFS.call(root).then(() => {
          if (screen.orientation && screen.orientation.lock) {
            try { screen.orientation.lock("landscape").catch(() => {}); } catch (e) {}
          }
        }).catch(() => {});
      }
      showRotateHint();
    };

    if (btnFs) btnFs.addEventListener("click", tryLandscape);

    // 首次进入 + 方向变化时检查是否需要显示竖屏提示
    showRotateHint();
    window.addEventListener("resize", showRotateHint);
    window.addEventListener("orientationchange", () => {
      setTimeout(showRotateHint, 150);
    });

    // 用户首次点击屏幕时尝试申请横屏（iOS 需要用户手势）
    const onFirstTap = () => {
      tryLandscape();
      window.removeEventListener("pointerdown", onFirstTap);
      window.removeEventListener("touchstart", onFirstTap);
    };
    window.addEventListener("pointerdown", onFirstTap);
    window.addEventListener("touchstart", onFirstTap);
  })();

  // ========== 启动 ==========
  // URL 参数支持：?players=1 (单人模式)
  startStage(1);
  requestAnimationFrame(loop);
})();
