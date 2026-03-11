import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, Heart, Skull, Trophy, Smartphone, Target, ArrowUpCircle, Settings, Eye, Zap, ShieldAlert, Ghost, Download } from 'lucide-react';

// --- Game Constants ---
const PLAYER_SPEED = 300;
const BULLET_SPEED = 1000;
const ENEMY_SPEED = 150;
const FIRE_RATE = 150; // ms between shots
const ZONE_SHRINK_SPEED = 3; // pixels per second (slower)
const ZONE_DAMAGE = 5; // per second

// --- Types ---
type Vector2 = { x: number; y: number };
type Player = Vector2 & { hp: number; maxHp: number; angle: number; radius: number; z: number; vz: number; walkCycle: number };
type Bullet = Vector2 & { vx: number; vy: number; life: number; damage: number; isPlayer: boolean };
type Enemy = Vector2 & { hp: number; maxHp: number; radius: number; speed: number; angle: number; walkCycle: number };
type Teammate = Player & { targetEnemy: Enemy | null; name: string; isDead: boolean };
type House = { x: number; y: number; width: number; height: number; color: string };
type DamageText = { x: number; y: number; text: string; color: string; life: number; maxLife: number; vy: number };

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [uiState, setUiState] = useState({
    appState: 'menu', // 'menu' | 'lobby' | 'playing'
    selectedMap: 'cf', // 'cf' (Big) | 'vv' (Small)
    rank: 'Diamond III',
    teamCodeInput: '',
    squad: [{ id: 'p1', name: 'You', isReal: true }],
    gameStarted: false,
    hp: 100,
    kills: 0,
    alive: 100,
    gameOver: false,
    victory: false,
    zoneRadius: 4000,
    isMobile: false,
    isPortrait: false,
    autoAim: false,
    modMenuOpen: false,
    mods: {
      autoHeadshot: false,
      autoAimbot: false,
      locationEsp: false,
      autoFire: false,
      unlimitedHealth: false,
    },
    skillActive: false,
    skillCooldown: 0,
  });

  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  const [modPos, setModPos] = useState({ x: 20, y: 100 });
  const dragRef = useRef({ isDragging: false, startX: 0, startY: 0, initialX: 0, initialY: 0, moved: false });

  // --- Mutable Game State ---
  const state = useRef({
    mapSize: 8000,
    player: { x: 4000, y: 4000, z: 0, vz: 0, hp: 100, maxHp: 100, angle: 0, radius: 20, walkCycle: 0 } as Player,
    teammates: [] as Teammate[],
    bullets: [] as Bullet[],
    enemies: [] as Enemy[],
    houses: [] as House[],
    damageTexts: [] as DamageText[],
    zone: { x: 4000, y: 4000, radius: 4000 },
    camera: { x: 0, y: 0 },
    keys: { w: false, a: false, s: false, d: false, ' ': false },
    mouse: { x: 0, y: 0, down: false },
    joystickMove: { x: 0, y: 0, active: false, originX: 0, originY: 0, identifier: -1 },
    joystickLook: { x: 0, y: 0, active: false, originX: 0, originY: 0, identifier: -1 },
    buttons: { fire: false, jump: false },
    autoAim: false,
    mods: {
      autoHeadshot: false,
      autoAimbot: false,
      locationEsp: false,
      autoFire: false,
    },
    skill: {
      active: false,
      timer: 0,
      cooldown: 0,
    },
    lastShot: 0,
    kills: 0,
    totalEnemiesSpawned: 0,
    maxEnemies: 49, // 50 alive including player
    lastTime: performance.now(),
    gameOver: false,
    gameStarted: false,
  });

  // Initialize Map (Houses)
  useEffect(() => {
    // Check if mobile
    if (window.innerWidth <= 768 || 'ontouchstart' in window) {
      setUiState(prev => ({ ...prev, isMobile: true }));
    }
  }, []);

  // Sync autoAim state to ref
  useEffect(() => {
    state.current.autoAim = uiState.autoAim;
  }, [uiState.autoAim]);

  // Sync mods state to ref
  useEffect(() => {
    state.current.mods = uiState.mods;
  }, [uiState.mods]);

  const enterLobby = async () => {
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      if (window.screen && window.screen.orientation && window.screen.orientation.lock) {
        await window.screen.orientation.lock('landscape');
      }
    } catch (e) {
      console.warn("Could not lock orientation", e);
    }
    setUiState(prev => ({ ...prev, appState: 'lobby' }));
  };

  const startGame = () => {
    const mapSize = uiState.selectedMap === 'cf' ? 8000 : 4000;
    const maxEnemies = uiState.selectedMap === 'cf' ? 96 : 46;
    
    state.current.mapSize = mapSize;
    state.current.maxEnemies = maxEnemies;
    state.current.player.x = mapSize / 2;
    state.current.player.y = mapSize / 2;
    state.current.player.hp = 100;
    state.current.zone = { x: mapSize / 2, y: mapSize / 2, radius: mapSize / 2 };
    state.current.enemies = [];
    state.current.bullets = [];
    state.current.damageTexts = [];
    state.current.kills = 0;
    state.current.totalEnemiesSpawned = 0;
    state.current.gameOver = false;
    state.current.gameStarted = true;

    // Spawn Teammates based on squad
    const teammates: Teammate[] = [];
    const spawnOffsets = [
      { x: -50, y: 0 },
      { x: 50, y: 0 },
      { x: 0, y: -50 }
    ];
    
    for (let i = 1; i < uiState.squad.length; i++) {
      const member = uiState.squad[i];
      const offset = spawnOffsets[i - 1];
      teammates.push({
        x: mapSize/2 + offset.x,
        y: mapSize/2 + offset.y,
        z: 0, vz: 0, hp: 100, maxHp: 100, angle: 0, radius: 20, walkCycle: 0,
        targetEnemy: null, name: member.name, isDead: false
      });
    }
    state.current.teammates = teammates;

    // Generate Houses
    const houses: House[] = [];
    const houseColors = ['#8b4513', '#a0522d', '#cd853f', '#d2691e', '#800000'];
    for (let i = 0; i < (mapSize === 8000 ? 150 : 50); i++) {
      houses.push({
        x: Math.random() * mapSize,
        y: Math.random() * mapSize,
        width: 100 + Math.random() * 150,
        height: 100 + Math.random() * 150,
        color: houseColors[Math.floor(Math.random() * houseColors.length)]
      });
    }
    state.current.houses = houses;

    setUiState(prev => ({ ...prev, appState: 'playing', alive: maxEnemies + 4, kills: 0, hp: 100, gameOver: false, victory: false, zoneRadius: mapSize / 2 }));
  };

  const activateSkill = () => {
    if (state.current.skill.cooldown <= 0 && !state.current.skill.active) {
      state.current.skill.active = true;
      state.current.skill.timer = 5; // 5 seconds of invisibility
      state.current.skill.cooldown = 15; // 15 seconds cooldown
      setUiState(prev => ({ ...prev, skillActive: true, skillCooldown: 15 }));
    }
  };

  // Game Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      setUiState(prev => ({ ...prev, isPortrait: window.innerHeight > window.innerWidth }));
    };
    window.addEventListener('resize', resize);
    resize();

    // --- Input Handlers ---
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key in state.current.keys) state.current.keys[key as keyof typeof state.current.keys] = true;
      if (e.key === ' ') {
        e.preventDefault(); // Prevent scrolling
        if (state.current.player.z === 0) state.current.player.vz = 300; // Jump velocity
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key in state.current.keys) state.current.keys[key as keyof typeof state.current.keys] = false;
    };
    const handleMouseMove = (e: MouseEvent) => {
      state.current.mouse.x = e.clientX;
      state.current.mouse.y = e.clientY;
    };
    const handleMouseDown = (e: MouseEvent) => {
      // Only trigger mouse fire if not clicking UI elements
      if ((e.target as HTMLElement).tagName !== 'BUTTON') {
        state.current.mouse.down = true;
      }
    };
    const handleMouseUp = () => (state.current.mouse.down = false);

    // --- Touch Handlers (Mobile) ---
    const handleTouchStart = (e: TouchEvent) => {
      if ((e.target as HTMLElement).tagName === 'BUTTON' || (e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      
      const s = state.current;
      const w = window.innerWidth;
      const h = window.innerHeight;
      
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        
        // Check if touching fire button area (bottom right)
        const isFireBtn = t.clientX > w - 120 && t.clientY > h - 120;
        // Check if touching jump button area
        const isJumpBtn = t.clientX > w - 220 && t.clientX < w - 120 && t.clientY > h - 120;

        if (isFireBtn) {
          s.buttons.fire = true;
        } else if (isJumpBtn) {
          if (s.player.z === 0) s.player.vz = 300;
        } else if (t.clientX < w / 2) {
          // Left side - Movement Joystick
          s.joystickMove.active = true;
          s.joystickMove.originX = t.clientX;
          s.joystickMove.originY = t.clientY;
          s.joystickMove.identifier = t.identifier;
        } else {
          // Right side - Look Joystick
          s.joystickLook.active = true;
          s.joystickLook.originX = t.clientX;
          s.joystickLook.originY = t.clientY;
          s.joystickLook.identifier = t.identifier;
        }
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if ((e.target as HTMLElement).tagName === 'BUTTON' || (e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      
      const s = state.current;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        
        if (t.identifier === s.joystickMove.identifier) {
          let dx = t.clientX - s.joystickMove.originX;
          let dy = t.clientY - s.joystickMove.originY;
          const dist = Math.sqrt(dx*dx + dy*dy);
          const maxDist = 50;
          if (dist > maxDist) {
            dx = (dx / dist) * maxDist;
            dy = (dy / dist) * maxDist;
          }
          s.joystickMove.x = dx / maxDist;
          s.joystickMove.y = dy / maxDist;
        } else if (t.identifier === s.joystickLook.identifier) {
          let dx = t.clientX - s.joystickLook.originX;
          let dy = t.clientY - s.joystickLook.originY;
          const dist = Math.sqrt(dx*dx + dy*dy);
          const maxDist = 50;
          if (dist > maxDist) {
            dx = (dx / dist) * maxDist;
            dy = (dy / dist) * maxDist;
          }
          s.joystickLook.x = dx / maxDist;
          s.joystickLook.y = dy / maxDist;
          
          if (dist > 10 && !s.autoAim) { // Deadzone
            s.player.angle = Math.atan2(dy, dx);
          }
        }
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if ((e.target as HTMLElement).tagName === 'BUTTON' || (e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      
      const s = state.current;
      const w = window.innerWidth;
      const h = window.innerHeight;

      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        
        const isFireBtn = t.clientX > w - 120 && t.clientY > h - 120;
        
        if (isFireBtn) {
          s.buttons.fire = false;
        } else if (t.identifier === s.joystickMove.identifier) {
          s.joystickMove.active = false;
          s.joystickMove.x = 0;
          s.joystickMove.y = 0;
          s.joystickMove.identifier = -1;
        } else if (t.identifier === s.joystickLook.identifier) {
          s.joystickLook.active = false;
          s.joystickLook.x = 0;
          s.joystickLook.y = 0;
          s.joystickLook.identifier = -1;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    
    canvas.addEventListener('touchstart', handleTouchStart, { passive: false });
    canvas.addEventListener('touchmove', handleTouchMove, { passive: false });
    canvas.addEventListener('touchend', handleTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', handleTouchEnd, { passive: false });

    // Main Update Loop
    const update = (time: number) => {
      animationFrameId = requestAnimationFrame(update);
      
      const s = state.current;
      const dt = (time - s.lastTime) / 1000;
      s.lastTime = time;

      if (!s.gameStarted || s.gameOver) return;

      // 1. Update Player Movement
      let dx = 0; let dy = 0;
      
      // Keyboard input
      if (s.keys.w) dy -= 1;
      if (s.keys.s) dy += 1;
      if (s.keys.a) dx -= 1;
      if (s.keys.d) dx += 1;

      // Joystick input overrides keyboard
      if (s.joystickMove.active) {
        dx = s.joystickMove.x;
        dy = s.joystickMove.y;
      } else if (dx !== 0 && dy !== 0) {
        // Normalize keyboard diagonal movement
        const len = Math.sqrt(dx * dx + dy * dy);
        dx /= len; dy /= len;
      }

      if (dx !== 0 || dy !== 0) {
        s.player.walkCycle += Math.sqrt(dx*dx + dy*dy) * PLAYER_SPEED * dt * 0.05;
      } else {
        s.player.walkCycle = 0;
      }

      let newPx = s.player.x + dx * PLAYER_SPEED * dt;
      let newPy = s.player.y + dy * PLAYER_SPEED * dt;

      // Map bounds
      newPx = Math.max(s.player.radius, Math.min(s.mapSize - s.player.radius, newPx));
      newPy = Math.max(s.player.radius, Math.min(s.mapSize - s.player.radius, newPy));

      // Simple House Collision (Player)
      let collision = false;
      for (const obs of s.houses) {
        if (
          newPx + s.player.radius > obs.x && newPx - s.player.radius < obs.x + obs.width &&
          newPy + s.player.radius > obs.y && newPy - s.player.radius < obs.y + obs.height
        ) {
          collision = true; break;
        }
      }
      if (!collision) {
        s.player.x = newPx;
        s.player.y = newPy;
      }

      // Jump Physics
      if (s.player.z > 0 || s.player.vz !== 0) {
        s.player.z += s.player.vz * dt;
        s.player.vz -= 800 * dt; // Gravity
        if (s.player.z <= 0) {
          s.player.z = 0;
          s.player.vz = 0;
        }
      }

      // Camera Follow
      s.camera.x = s.player.x - canvas.width / 2;
      s.camera.y = s.player.y - canvas.height / 2;

      // Skill Logic
      if (s.skill.active) {
        s.skill.timer -= dt;
        if (s.skill.timer <= 0) {
          s.skill.active = false;
        }
      }
      if (s.skill.cooldown > 0) {
        s.skill.cooldown -= dt;
      }

      // --- Auto Aim Logic ---
      let targetEnemy: Enemy | null = null;
      if ((s.autoAim || s.mods.autoAimbot) && s.enemies.length > 0) {
        let minDist = Infinity;
        for (const e of s.enemies) {
          const dist = Math.sqrt((e.x - s.player.x)**2 + (e.y - s.player.y)**2);
          if (dist < 800 && dist < minDist) { // 800px aim range
            minDist = dist;
            targetEnemy = e;
          }
        }
      }

      // Player Aim Angle
      if (targetEnemy) {
        // Auto aim at closest enemy
        s.player.angle = Math.atan2(targetEnemy.y - s.player.y, targetEnemy.x - s.player.x);
      } else if (!s.joystickLook.active && !('ontouchstart' in window)) {
        // Mouse aim (desktop)
        s.player.angle = Math.atan2(
          s.mouse.y - (s.player.y - s.camera.y),
          s.mouse.x - (s.player.x - s.camera.x)
        );
      }

      // 2. Shooting
      const isFiring = s.mouse.down || s.buttons.fire || s.keys[' '] || (s.mods.autoFire && targetEnemy != null); // Spacebar also fires on desktop for ease
      
      if (isFiring && time - s.lastShot > FIRE_RATE) {
        s.lastShot = time;
        
        // Calculate barrel tip position
        const barrelX = 38;
        const barrelY = 8;
        const spawnX = s.player.x + Math.cos(s.player.angle) * barrelX - Math.sin(s.player.angle) * barrelY;
        const spawnY = s.player.y + Math.sin(s.player.angle) * barrelX + Math.cos(s.player.angle) * barrelY;

        s.bullets.push({
          x: spawnX,
          y: spawnY,
          vx: Math.cos(s.player.angle) * BULLET_SPEED,
          vy: Math.sin(s.player.angle) * BULLET_SPEED,
          life: 2.0, // seconds
          damage: s.mods.autoHeadshot ? 1000 : 25,
          isPlayer: true,
        });
      }

      // Teammates Logic
      for (const t of s.teammates) {
        if (t.isDead) continue;
        
        // Find target
        let tTarget: Enemy | null = null;
        let tMinDist = Infinity;
        for (const e of s.enemies) {
          const dist = Math.sqrt((e.x - t.x)**2 + (e.y - t.y)**2);
          if (dist < 600 && dist < tMinDist) {
            tMinDist = dist;
            tTarget = e;
          }
        }
        
        if (tTarget) {
          t.angle = Math.atan2(tTarget.y - t.y, tTarget.x - t.x);
          // Shoot
          if (Math.random() < 0.05) { // Random fire rate
            s.bullets.push({
              x: t.x + Math.cos(t.angle) * 38,
              y: t.y + Math.sin(t.angle) * 38,
              vx: Math.cos(t.angle) * BULLET_SPEED,
              vy: Math.sin(t.angle) * BULLET_SPEED,
              life: 2.0,
              damage: 20,
              isPlayer: true,
            });
          }
        } else {
          // Follow player
          const pDist = Math.sqrt((s.player.x - t.x)**2 + (s.player.y - t.y)**2);
          if (pDist > 150) {
            t.angle = Math.atan2(s.player.y - t.y, s.player.x - t.x);
            t.x += Math.cos(t.angle) * PLAYER_SPEED * 0.8 * dt;
            t.y += Math.sin(t.angle) * PLAYER_SPEED * 0.8 * dt;
            t.walkCycle += PLAYER_SPEED * 0.8 * dt * 0.05;
          } else {
            t.walkCycle = 0;
          }
        }
        
        // Zone damage
        const distToCenter = Math.sqrt((t.x - s.zone.x)**2 + (t.y - s.zone.y)**2);
        if (distToCenter > s.zone.radius) {
          t.hp -= ZONE_DAMAGE * dt;
        }
        if (t.hp <= 0) t.isDead = true;
      }

      // 3. Update Bullets
      for (let i = s.bullets.length - 1; i >= 0; i--) {
        const b = s.bullets[i];
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.life -= dt;

        // Bullet hit house
        let hitObs = false;
        for (const obs of s.houses) {
          if (b.x > obs.x && b.x < obs.x + obs.width && b.y > obs.y && b.y < obs.y + obs.height) {
            hitObs = true; break;
          }
        }

        if (b.life <= 0 || hitObs) {
          s.bullets.splice(i, 1);
        }
      }

      // 4. Spawn Enemies
      if (s.enemies.length < 15 && s.totalEnemiesSpawned < s.maxEnemies) {
        // Spawn outside camera view
        const angle = Math.random() * Math.PI * 2;
        const dist = Math.max(canvas.width, canvas.height) + 100;
        s.enemies.push({
          x: s.player.x + Math.cos(angle) * dist,
          y: s.player.y + Math.sin(angle) * dist,
          hp: 100, maxHp: 100, radius: 20,
          speed: ENEMY_SPEED * (0.8 + Math.random() * 0.4),
          angle: 0,
          walkCycle: 0
        });
        s.totalEnemiesSpawned++;
      }

      // 5. Update Enemies
      for (let i = s.enemies.length - 1; i >= 0; i--) {
        const e = s.enemies[i];
        
        // Move towards player
        const edx = s.player.x - e.x;
        const edy = s.player.y - e.y;
        const dist = Math.sqrt(edx * edx + edy * edy);
        
        if (dist > 0 && !s.skill.active) {
          e.x += (edx / dist) * e.speed * dt;
          e.y += (edy / dist) * e.speed * dt;
          e.angle = Math.atan2(edy, edx);
          e.walkCycle += e.speed * dt * 0.05;
        }

        // Damage Player
        if (dist < s.player.radius + e.radius && s.player.z < 20 && !s.skill.active && !s.mods.unlimitedHealth) { // Can jump over some damage
          s.player.hp -= 20 * dt;
        }

        // Bullet Collision
        for (let j = s.bullets.length - 1; j >= 0; j--) {
          const b = s.bullets[j];
          if (!b.isPlayer) continue; // Enemies don't shoot yet, but just in case
          const bdist = Math.sqrt((b.x - e.x) ** 2 + (b.y - e.y) ** 2);
          if (bdist < e.radius + 5) {
            e.hp -= b.damage;
            
            // Add damage text
            const isHeadshot = b.damage >= 1000;
            s.damageTexts.push({
              x: e.x + (Math.random() * 20 - 10),
              y: e.y - 20,
              text: isHeadshot ? 'HEADSHOT!' : Math.floor(b.damage).toString(),
              color: isHeadshot ? '#ef4444' : '#fef08a',
              life: 1.0,
              maxLife: 1.0,
              vy: 50
            });
            
            s.bullets.splice(j, 1);
          }
        }

        // Zone Damage to Enemies
        const zDistE = Math.sqrt((e.x - s.zone.x)**2 + (e.y - s.zone.y)**2);
        if (zDistE > s.zone.radius) {
          e.hp -= ZONE_DAMAGE * dt;
        }

        if (e.hp <= 0) {
          s.enemies.splice(i, 1);
          s.kills++;
        }
      }

      // Update Damage Texts
      for (let i = s.damageTexts.length - 1; i >= 0; i--) {
        const dtObj = s.damageTexts[i];
        dtObj.y -= dtObj.vy * dt;
        dtObj.life -= dt;
        if (dtObj.life <= 0) {
          s.damageTexts.splice(i, 1);
        }
      }

      // 6. Update Zone
      s.zone.radius = Math.max(100, s.zone.radius - ZONE_SHRINK_SPEED * dt);
      
      // Zone Damage to Player
      const zDistP = Math.sqrt((s.player.x - s.zone.x)**2 + (s.player.y - s.zone.y)**2);
      if (zDistP > s.zone.radius) {
        s.player.hp -= ZONE_DAMAGE * dt;
      }

      // 7. Check Game Over / Victory
      const aliveCount = (s.maxEnemies - s.totalEnemiesSpawned) + s.enemies.length + 1;
      
      if (s.player.hp <= 0) {
        s.gameOver = true;
        setUiState(prev => ({ ...prev, hp: 0, gameOver: true, victory: false }));
      } else if (aliveCount === 1) {
        s.gameOver = true;
        setUiState(prev => ({ ...prev, gameOver: true, victory: true, alive: 1 }));
      }

      // Update UI state periodically (not every frame to save performance)
      if (Math.floor(time) % 5 === 0) {
        setUiState(prev => ({
          ...prev,
          hp: Math.max(0, s.player.hp),
          kills: s.kills,
          alive: aliveCount,
          gameOver: s.gameOver,
          victory: aliveCount === 1,
          zoneRadius: s.zone.radius,
          skillActive: s.skill.active,
          skillCooldown: s.skill.cooldown,
        }));
      }

      // --- DRAWING ---
      ctx.fillStyle = '#4d7c0f'; // Grass background
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.save();
      ctx.translate(-s.camera.x, -s.camera.y);

      // Draw Grid (optional, for texture)
      ctx.strokeStyle = '#3f6212';
      ctx.lineWidth = 2;
      const gridSize = 100;
      const startX = Math.floor(s.camera.x / gridSize) * gridSize;
      const startY = Math.floor(s.camera.y / gridSize) * gridSize;
      ctx.beginPath();
      for (let x = startX; x < s.camera.x + canvas.width; x += gridSize) {
        ctx.moveTo(x, s.camera.y); ctx.lineTo(x, s.camera.y + canvas.height);
      }
      for (let y = startY; y < s.camera.y + canvas.height; y += gridSize) {
        ctx.moveTo(s.camera.x, y); ctx.lineTo(s.camera.x + canvas.width, y);
      }
      ctx.stroke();

      // Draw Map Bounds
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 10;
      ctx.strokeRect(0, 0, s.mapSize, s.mapSize);

      // Draw Zone
      ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(s.zone.x, s.zone.y, s.zone.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      
      // Draw Outside Zone (Darker)
      ctx.fillStyle = 'rgba(0, 0, 20, 0.4)';
      ctx.beginPath();
      ctx.rect(s.camera.x, s.camera.y, canvas.width, canvas.height);
      ctx.arc(s.zone.x, s.zone.y, s.zone.radius, 0, Math.PI * 2, true);
      ctx.fill();

      // Draw Houses
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 4;
      for (const obs of s.houses) {
        // Only draw if in camera view
        if (obs.x + obs.width > s.camera.x && obs.x < s.camera.x + canvas.width &&
            obs.y + obs.height > s.camera.y && obs.y < s.camera.y + canvas.height) {
          
          // Shadow
          ctx.fillStyle = 'rgba(0,0,0,0.3)';
          ctx.fillRect(obs.x + 10, obs.y + 10, obs.width, obs.height);
          
          // Roof
          ctx.fillStyle = obs.color;
          ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
          ctx.strokeRect(obs.x, obs.y, obs.width, obs.height);
          
          // Roof lines (details)
          ctx.beginPath();
          ctx.moveTo(obs.x, obs.y);
          ctx.lineTo(obs.x + obs.width/2, obs.y + obs.height/2);
          ctx.lineTo(obs.x + obs.width, obs.y);
          ctx.moveTo(obs.x + obs.width/2, obs.y + obs.height/2);
          ctx.lineTo(obs.x + obs.width/2, obs.y + obs.height);
          ctx.stroke();
        }
      }

      // Draw Bullets
      ctx.fillStyle = '#fbbf24';
      for (const b of s.bullets) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw Teammates
      for (const t of s.teammates) {
        if (t.isDead) continue;
        ctx.save();
        ctx.translate(t.x, t.y);
        
        // Shadow
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 5;

        // Feet
        ctx.fillStyle = '#064e3b'; // Dark green
        const tFoot = Math.sin(t.walkCycle) * 12;
        ctx.beginPath(); ctx.ellipse(tFoot, -12, 8, 5, 0, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(-tFoot, 12, 8, 5, 0, 0, Math.PI*2); ctx.fill();

        ctx.rotate(t.angle);

        // Shoulders
        ctx.fillStyle = '#10b981'; // Green shirt
        ctx.beginPath();
        ctx.ellipse(0, 0, 14, 22, 0, 0, Math.PI * 2);
        ctx.fill();

        // Gun
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(10, 8, 20, 4);

        // Hands
        ctx.fillStyle = '#fcd34d';
        ctx.beginPath(); ctx.arc(10, 8, 4, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(20, 8, 4, 0, Math.PI*2); ctx.fill();

        // Head
        ctx.fillStyle = '#fcd34d';
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.restore();
        
        // Teammate Name & HP
        ctx.fillStyle = 'white';
        ctx.font = '10px Arial';
        ctx.textAlign = 'center';
        ctx.fillText(t.name, t.x, t.y - 35);
        
        ctx.fillStyle = '#000';
        ctx.fillRect(t.x - 20, t.y - 30, 40, 6);
        ctx.fillStyle = '#3b82f6'; // Blue HP for teammates
        ctx.fillRect(t.x - 20, t.y - 30, 40 * (t.hp / t.maxHp), 6);
      }

      // Draw Enemies
      for (const e of s.enemies) {
        // ESP Lines
        if (s.mods.locationEsp) {
          ctx.strokeStyle = 'rgba(255, 0, 0, 0.5)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(s.player.x, s.player.y);
          ctx.lineTo(e.x, e.y);
          ctx.stroke();
          
          // ESP Box
          ctx.strokeStyle = 'red';
          ctx.strokeRect(e.x - 20, e.y - 30, 40, 60);
          
          // Distance
          const dist = Math.sqrt((e.x - s.player.x)**2 + (e.y - s.player.y)**2);
          ctx.fillStyle = 'white';
          ctx.font = '10px Arial';
          ctx.fillText(`${Math.floor(dist)}m`, e.x - 15, e.y - 35);
        }

        ctx.save();
        ctx.translate(e.x, e.y);
        
        // Shadow
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath(); ctx.ellipse(5, 5, 14, 14, 0, 0, Math.PI*2); ctx.fill();

        ctx.rotate(e.angle);

        // Feet
        ctx.fillStyle = '#7f1d1d';
        const eFoot = Math.sin(e.walkCycle) * 12;
        ctx.beginPath(); ctx.ellipse(eFoot, -12, 8, 5, 0, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(-eFoot, 12, 8, 5, 0, 0, Math.PI*2); ctx.fill();

        // Shadow for body
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 5;

        // Shoulders
        ctx.fillStyle = '#dc2626'; // Red shirt
        ctx.beginPath();
        ctx.ellipse(0, 0, 14, 22, 0, 0, Math.PI * 2);
        ctx.fill();

        // Gun
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(10, 8, 20, 4);

        // Hands
        ctx.fillStyle = '#fcd34d';
        ctx.beginPath(); ctx.arc(10, 8, 4, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(20, 8, 4, 0, Math.PI*2); ctx.fill();

        // Head
        ctx.fillStyle = '#fcd34d';
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#9a3412';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Reset shadow
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        ctx.restore();
        
        // Enemy Health Bar
        ctx.fillStyle = '#000';
        ctx.fillRect(e.x - 20, e.y - 30, 40, 6);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(e.x - 20, e.y - 30, 40 * (e.hp / e.maxHp), 6);
      }

      // Draw Damage Texts
      for (const dtObj of s.damageTexts) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, dtObj.life / dtObj.maxLife);
        ctx.fillStyle = dtObj.color;
        ctx.font = 'bold 20px Arial';
        ctx.textAlign = 'center';
        ctx.shadowColor = 'black';
        ctx.shadowBlur = 4;
        ctx.fillText(dtObj.text, dtObj.x, dtObj.y);
        ctx.restore();
      }

      // Draw Player
      ctx.save();
      if (s.skill.active) {
        ctx.globalAlpha = 0.3; // Transparent when invisible
      }
      // Apply jump offset (z) to visual position
      ctx.translate(s.player.x, s.player.y - s.player.z);
      
      // Player Shadow (stays on ground)
      ctx.save();
      ctx.translate(0, s.player.z); // Move back down to ground level
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); 
      // Shadow gets smaller as player jumps higher
      const shadowScale = Math.max(0.5, 1 - (s.player.z / 200));
      ctx.ellipse(5, 5, 14 * shadowScale, 14 * shadowScale, 0, 0, Math.PI*2); 
      ctx.fill();
      ctx.restore();

      ctx.rotate(s.player.angle);
      
      // Feet
      ctx.fillStyle = '#1e3a8a';
      const pFoot = Math.sin(s.player.walkCycle) * 12;
      ctx.beginPath(); ctx.ellipse(pFoot, -12, 8, 5, 0, 0, Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-pFoot, 12, 8, 5, 0, 0, Math.PI*2); ctx.fill();

      // Shadow for body
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 5;

      // Shoulders
      ctx.fillStyle = '#2563eb'; // Blue shirt
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 22, 0, 0, Math.PI * 2);
      ctx.fill();

      // AK-47
      ctx.save();
      ctx.translate(10, 8);
      // Stock
      ctx.fillStyle = '#8B4513'; // Wood
      ctx.fillRect(-10, -3, 12, 6);
      // Receiver & Barrel
      ctx.fillStyle = '#374151'; // Metal
      ctx.fillRect(2, -2, 28, 4);
      // Magazine
      ctx.fillStyle = '#1f2937';
      ctx.beginPath();
      ctx.arc(12, 2, 6, 0, Math.PI);
      ctx.fill();
      ctx.restore();

      // Hands
      ctx.fillStyle = '#fcd34d';
      ctx.beginPath(); ctx.arc(10, 8, 4, 0, Math.PI*2); ctx.fill(); // Right hand
      ctx.beginPath(); ctx.arc(25, 8, 4, 0, Math.PI*2); ctx.fill(); // Left hand

      // Head
      ctx.fillStyle = '#fcd34d';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1;
      ctx.stroke();
      
      // Reset shadow
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      ctx.restore();

      ctx.restore();

      // --- Draw UI Overlay (Joysticks) ---
      if (s.joystickMove.active) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.beginPath();
        ctx.arc(s.joystickMove.originX, s.joystickMove.originY, 60, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.beginPath();
        ctx.arc(s.joystickMove.originX + s.joystickMove.x * 60, s.joystickMove.originY + s.joystickMove.y * 60, 25, 0, Math.PI * 2);
        ctx.fill();
      }

      if (s.joystickLook.active) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.beginPath();
        ctx.arc(s.joystickLook.originX, s.joystickLook.originY, 60, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.beginPath();
        ctx.arc(s.joystickLook.originX + s.joystickLook.x * 60, s.joystickLook.originY + s.joystickLook.y * 60, 25, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw Crosshair at mouse (only on desktop)
      if (!('ontouchstart' in window)) {
        ctx.strokeStyle = targetEnemy && (s.autoAim || s.mods.autoAimbot) ? 'rgba(239, 68, 68, 0.8)' : 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(s.mouse.x - 10, s.mouse.y); ctx.lineTo(s.mouse.x + 10, s.mouse.y);
        ctx.moveTo(s.mouse.x, s.mouse.y - 10); ctx.lineTo(s.mouse.x, s.mouse.y + 10);
        ctx.stroke();
        
        if (targetEnemy && (s.autoAim || s.mods.autoAimbot)) {
          ctx.beginPath();
          ctx.arc(s.mouse.x, s.mouse.y, 15, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    };

    animationFrameId = requestAnimationFrame(update);

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      
      canvas.removeEventListener('touchstart', handleTouchStart);
      canvas.removeEventListener('touchmove', handleTouchMove);
      canvas.removeEventListener('touchend', handleTouchEnd);
      canvas.removeEventListener('touchcancel', handleTouchEnd);
      
      cancelAnimationFrame(animationFrameId);
    };
  }, [uiState.autoAim]); // Re-bind if autoAim changes to ensure closure gets updated state

  return (
    <div className="relative w-full h-screen overflow-hidden bg-black cursor-none select-none touch-none">
      {uiState.appState === 'menu' && (
        <div className="absolute inset-0 bg-zinc-900 z-[200] flex flex-col items-center justify-center pointer-events-auto">
          <h1 className="text-5xl md:text-7xl font-black text-transparent bg-clip-text bg-gradient-to-b from-blue-400 to-blue-700 mb-8 drop-shadow-lg">
            BATTLE ROYALE
          </h1>
          <button 
            onClick={enterLobby}
            className="px-12 py-6 bg-blue-600 text-white font-black text-2xl rounded-full hover:bg-blue-500 transition-colors hover:scale-105 active:scale-95 shadow-[0_0_40px_rgba(37,99,235,0.5)]"
          >
            TAP TO START
          </button>
          <button 
            onClick={() => {
              if (deferredPrompt) {
                deferredPrompt.prompt();
                deferredPrompt.userChoice.then((choiceResult: any) => {
                  if (choiceResult.outcome === 'accepted') {
                    console.log('User accepted the install prompt');
                  }
                  setDeferredPrompt(null);
                });
              } else {
                alert('আপনার ব্রাউজার থেকে "Add to Home Screen" বা "Install App" অপশনটি ব্যবহার করে গেমটি ইনস্টল করুন।\n\n(যদি আপনি প্রিভিউ মোডে থাকেন, তবে প্রথমে গেমটি একটি নতুন ট্যাবে খুলুন)');
              }
            }}
            className="mt-6 px-8 py-4 bg-zinc-800 text-white font-bold text-lg rounded-full hover:bg-zinc-700 transition-colors hover:scale-105 active:scale-95 flex items-center gap-2 border border-white/10"
          >
            <Download size={20} />
            INSTALL GAME
          </button>
          <p className="mt-8 text-zinc-500 text-sm">Requires Landscape Mode on Mobile</p>
        </div>
      )}

      {uiState.appState === 'lobby' && (
        <div className="absolute inset-0 bg-zinc-900 z-[200] flex flex-col items-center justify-center pointer-events-auto p-4 md:p-8">
          <div className="w-full max-w-4xl bg-black/50 border border-white/10 rounded-3xl p-6 md:p-10 flex flex-col md:flex-row gap-8">
            {/* Left Side: Profile & Rank */}
            <div className="flex-1 flex flex-col gap-6">
              <div className="bg-zinc-800/50 rounded-2xl p-6 border border-white/5 flex items-center gap-4">
                <div className="w-16 h-16 bg-blue-500 rounded-full flex items-center justify-center text-2xl font-bold text-white shadow-[0_0_20px_rgba(59,130,246,0.5)]">
                  P1
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-white">Player 1</h2>
                  <p className="text-blue-400 font-bold flex items-center gap-1"><Trophy size={16} /> {uiState.rank}</p>
                </div>
              </div>

              {/* Map Selection */}
              <div className="bg-zinc-800/50 rounded-2xl p-6 border border-white/5">
                <h3 className="text-white font-bold mb-4 uppercase tracking-widest text-sm">Select Map</h3>
                <div className="flex gap-4">
                  <button 
                    onClick={() => setUiState(prev => ({ ...prev, selectedMap: 'cf' }))}
                    className={`flex-1 p-4 rounded-xl border-2 transition-all ${uiState.selectedMap === 'cf' ? 'border-blue-500 bg-blue-500/20' : 'border-white/10 bg-black/50 hover:bg-white/5'}`}
                  >
                    <div className="text-xl font-black text-white mb-1">CF</div>
                    <div className="text-xs text-zinc-400">Big Map (100 Players)</div>
                  </button>
                  <button 
                    onClick={() => setUiState(prev => ({ ...prev, selectedMap: 'vv' }))}
                    className={`flex-1 p-4 rounded-xl border-2 transition-all ${uiState.selectedMap === 'vv' ? 'border-blue-500 bg-blue-500/20' : 'border-white/10 bg-black/50 hover:bg-white/5'}`}
                  >
                    <div className="text-xl font-black text-white mb-1">VV</div>
                    <div className="text-xs text-zinc-400">Small Map (50 Players)</div>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Side: Squad & Start */}
            <div className="flex-1 flex flex-col gap-6">
              <div className="bg-zinc-800/50 rounded-2xl p-6 border border-white/5 flex-1">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-white font-bold uppercase tracking-widest text-sm">Squad ({uiState.squad.length}/4)</h3>
                </div>
                <div className="flex flex-col gap-3">
                  {uiState.squad.map((member, idx) => (
                    <div key={member.id} className={`flex items-center gap-3 p-3 rounded-lg border ${member.id === 'p1' ? 'bg-blue-500/20 border-blue-500/30' : 'bg-black/50 border-white/5'}`}>
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white ${member.id === 'p1' ? 'bg-blue-500' : 'bg-green-600'}`}>
                        P{idx + 1}
                      </div>
                      <span className="text-white font-bold">{member.name}</span>
                    </div>
                  ))}
                  {/* Empty slots */}
                  {Array.from({ length: 4 - uiState.squad.length }).map((_, idx) => (
                    <div key={`empty-${idx}`} className="flex items-center gap-3 bg-black/20 p-3 rounded-lg border border-white/5 border-dashed opacity-50">
                      <div className="w-10 h-10 rounded-full border border-dashed border-white/20 flex items-center justify-center text-sm font-bold text-white/50">?</div>
                      <span className="text-white/50 font-bold">Waiting...</span>
                    </div>
                  ))}
                </div>
                {uiState.squad.length < 4 && (
                  <div className="mt-4 pt-4 border-t border-white/10 flex gap-2">
                    <input
                      type="text"
                      placeholder="Team Code"
                      value={uiState.teamCodeInput}
                      onChange={(e) => setUiState(prev => ({ ...prev, teamCodeInput: e.target.value }))}
                      className="bg-black/50 border border-white/10 rounded-lg px-3 py-2 text-white text-sm flex-1 focus:outline-none focus:border-blue-500"
                      maxLength={4}
                    />
                    <button
                      onClick={() => {
                        if (uiState.teamCodeInput === '4321') {
                          setUiState(prev => ({
                            ...prev,
                            squad: [
                              { id: 'p1', name: 'You', isReal: true },
                              { id: 'p2', name: 'Arif', isReal: true },
                              { id: 'p3', name: 'Rakib', isReal: true },
                              { id: 'p4', name: 'Sajid', isReal: true }
                            ],
                            teamCodeInput: ''
                          }));
                        } else {
                          alert('Invalid Team Code! Try 4321');
                        }
                      }}
                      className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg text-sm font-bold transition-colors"
                    >
                      JOIN
                    </button>
                  </div>
                )}
              </div>

              <button 
                onClick={startGame}
                className="w-full py-6 bg-blue-600 text-white font-black text-2xl rounded-2xl hover:bg-blue-500 transition-colors hover:scale-[1.02] active:scale-[0.98] shadow-[0_0_40px_rgba(37,99,235,0.5)]"
              >
                MATCHMAKING
              </button>
            </div>
          </div>
        </div>
      )}

      <canvas ref={canvasRef} className="block w-full h-full touch-none" />

      {/* Draggable Mod Menu Button */}
      {uiState.appState === 'playing' && (
        <div
          className="absolute z-[300] w-14 h-14 bg-zinc-900 border-2 border-blue-500 rounded-full flex items-center justify-center shadow-[0_0_15px_rgba(59,130,246,0.5)] cursor-move touch-none pointer-events-auto"
          style={{ left: modPos.x, top: modPos.y }}
          onPointerDown={(e) => {
            dragRef.current.isDragging = true;
            dragRef.current.moved = false;
            dragRef.current.startX = e.clientX;
            dragRef.current.startY = e.clientY;
            dragRef.current.initialX = modPos.x;
            dragRef.current.initialY = modPos.y;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!dragRef.current.isDragging) return;
            const dx = e.clientX - dragRef.current.startX;
            const dy = e.clientY - dragRef.current.startY;
            if (Math.abs(dx) > 5 || Math.abs(dy) > 5) dragRef.current.moved = true;
            
            // Keep within bounds
            const newX = Math.max(0, Math.min(window.innerWidth - 56, dragRef.current.initialX + dx));
            const newY = Math.max(0, Math.min(window.innerHeight - 56, dragRef.current.initialY + dy));
            
            setModPos({ x: newX, y: newY });
          }}
          onPointerUp={(e) => {
            if (!dragRef.current.isDragging) return;
            dragRef.current.isDragging = false;
            e.currentTarget.releasePointerCapture(e.pointerId);
            if (!dragRef.current.moved) {
              setUiState(prev => ({ ...prev, modMenuOpen: !prev.modMenuOpen }));
            }
          }}
        >
          <span className="text-blue-500 font-black text-2xl select-none">M</span>
        </div>
      )}

      {/* UI Overlay */}
      <div className="absolute top-0 left-0 w-full p-4 md:p-6 pointer-events-none flex justify-between items-start">
        {/* Health Bar */}
        <div className="bg-black/50 backdrop-blur p-3 md:p-4 rounded-xl border border-white/10 w-48 md:w-64">
          <div className="flex items-center gap-2 text-white mb-2">
            <Heart className="text-red-500" size={20} fill="currentColor" />
            <span className="font-bold text-base md:text-lg">HP {Math.ceil(uiState.hp)}/100</span>
          </div>
          <div className="w-full h-3 md:h-4 bg-zinc-800 rounded-full overflow-hidden">
            <div 
              className="h-full bg-gradient-to-r from-red-500 to-green-500 transition-all duration-200"
              style={{ width: `${Math.max(0, uiState.hp)}%` }}
            />
          </div>
        </div>

        {/* Top Right Controls & Stats */}
        <div className="flex flex-col items-end gap-4">
          {/* Auto Aim Toggle */}
          <button 
            className={`pointer-events-auto flex items-center gap-2 px-4 py-2 rounded-full border-2 transition-colors ${
              uiState.autoAim 
                ? 'bg-red-500/20 border-red-500 text-red-500' 
                : 'bg-black/50 border-white/20 text-white/50'
            }`}
            onClick={() => setUiState(prev => ({ ...prev, autoAim: !prev.autoAim }))}
          >
            <Target size={18} />
            <span className="font-bold text-xs uppercase tracking-wider">Auto Aim {uiState.autoAim ? 'ON' : 'OFF'}</span>
          </button>

          {/* Stats */}
          <div className="flex gap-2 md:gap-4">
            <div className="bg-black/50 backdrop-blur px-4 py-2 md:px-6 md:py-3 rounded-xl border border-white/10 flex flex-col items-center">
              <span className="text-zinc-400 text-[10px] md:text-xs font-bold uppercase tracking-wider mb-1">Alive</span>
              <div className="flex items-center gap-1 md:gap-2 text-white">
                <Skull size={16} className="md:w-[18px] md:h-[18px]" />
                <span className="font-bold text-lg md:text-xl">{uiState.alive}</span>
              </div>
            </div>
            <div className="bg-black/50 backdrop-blur px-4 py-2 md:px-6 md:py-3 rounded-xl border border-white/10 flex flex-col items-center">
              <span className="text-zinc-400 text-[10px] md:text-xs font-bold uppercase tracking-wider mb-1">Kills</span>
              <div className="flex items-center gap-1 md:gap-2 text-white">
                <Crosshair size={16} className="text-red-400 md:w-[18px] md:h-[18px]" />
                <span className="font-bold text-lg md:text-xl">{uiState.kills}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mod Menu Panel */}
      {uiState.modMenuOpen && !uiState.gameOver && (
        <div className="absolute top-24 right-4 md:right-6 w-64 bg-black/80 backdrop-blur-md border border-purple-500/30 rounded-xl p-4 pointer-events-auto">
          <h3 className="text-purple-400 font-bold text-sm uppercase tracking-widest mb-4 flex items-center gap-2">
            <ShieldAlert size={16} /> Mod Menu
          </h3>
          <div className="flex flex-col gap-3">
            <label className="flex items-center justify-between text-white cursor-pointer">
              <span className="text-sm flex items-center gap-2"><Crosshair size={14} className="text-red-400"/> Auto Headshot</span>
              <input 
                type="checkbox" 
                className="w-4 h-4 accent-purple-500"
                checked={uiState.mods.autoHeadshot}
                onChange={(e) => setUiState(prev => ({ ...prev, mods: { ...prev.mods, autoHeadshot: e.target.checked } }))}
              />
            </label>
            <label className="flex items-center justify-between text-white cursor-pointer">
              <span className="text-sm flex items-center gap-2"><Target size={14} className="text-blue-400"/> Auto Aimbot</span>
              <input 
                type="checkbox" 
                className="w-4 h-4 accent-purple-500"
                checked={uiState.mods.autoAimbot}
                onChange={(e) => setUiState(prev => ({ ...prev, mods: { ...prev.mods, autoAimbot: e.target.checked } }))}
              />
            </label>
            <label className="flex items-center justify-between text-white cursor-pointer">
              <span className="text-sm flex items-center gap-2"><Eye size={14} className="text-green-400"/> Location (ESP)</span>
              <input 
                type="checkbox" 
                className="w-4 h-4 accent-purple-500"
                checked={uiState.mods.locationEsp}
                onChange={(e) => setUiState(prev => ({ ...prev, mods: { ...prev.mods, locationEsp: e.target.checked } }))}
              />
            </label>
            <label className="flex items-center justify-between text-white cursor-pointer">
              <span className="text-sm flex items-center gap-2"><Zap size={14} className="text-yellow-400"/> Auto Fire</span>
              <input 
                type="checkbox" 
                className="w-4 h-4 accent-purple-500"
                checked={uiState.mods.autoFire}
                onChange={(e) => setUiState(prev => ({ ...prev, mods: { ...prev.mods, autoFire: e.target.checked } }))}
              />
            </label>
            <label className="flex items-center justify-between text-white cursor-pointer">
              <span className="text-sm flex items-center gap-2"><Heart size={14} className="text-pink-400"/> Unlimited HP</span>
              <input 
                type="checkbox" 
                className="w-4 h-4 accent-purple-500"
                checked={uiState.mods.unlimitedHealth}
                onChange={(e) => setUiState(prev => ({ ...prev, mods: { ...prev.mods, unlimitedHealth: e.target.checked } }))}
              />
            </label>
          </div>
        </div>
      )}

      {/* Skill Button (Desktop & Mobile) */}
      {!uiState.gameOver && (
        <div className="absolute bottom-28 right-4 md:bottom-10 md:right-1/4 pointer-events-auto flex flex-col items-center">
          <button 
            className={`w-16 h-16 md:w-20 md:h-20 rounded-full border-2 flex items-center justify-center transition-all ${
              uiState.skillActive 
                ? 'bg-blue-500/50 border-blue-400 shadow-[0_0_20px_rgba(59,130,246,0.8)]' 
                : uiState.skillCooldown > 0 
                  ? 'bg-zinc-800/80 border-zinc-600 text-zinc-500 cursor-not-allowed' 
                  : 'bg-black/50 border-blue-500/50 text-blue-400 hover:bg-blue-500/20'
            }`}
            onClick={activateSkill}
            disabled={uiState.skillCooldown > 0 || uiState.skillActive}
          >
            {uiState.skillActive ? (
              <Ghost size={28} className="text-white animate-pulse" />
            ) : uiState.skillCooldown > 0 ? (
              <span className="font-bold text-xl">{Math.ceil(uiState.skillCooldown)}</span>
            ) : (
              <Zap size={28} />
            )}
          </button>
          <div className="text-center mt-2 text-xs font-bold tracking-widest uppercase text-blue-300 drop-shadow-md">
            {uiState.skillActive ? 'Invisible' : 'Skill'}
          </div>
        </div>
      )}

      {/* Mobile Controls Overlay */}
      {uiState.isMobile && !uiState.gameOver && (
        <>
          {/* Left Side Helper */}
          <div className="absolute bottom-10 left-10 pointer-events-none opacity-30 flex flex-col items-center text-white">
            <div className="w-16 h-16 rounded-full border-2 border-dashed border-white flex items-center justify-center mb-2">
              <div className="w-4 h-4 bg-white rounded-full"></div>
            </div>
            <span className="text-xs font-bold tracking-widest uppercase">Move</span>
          </div>

          {/* Right Side Helper (Look) */}
          <div className="absolute bottom-32 right-10 pointer-events-none opacity-30 flex flex-col items-center text-white">
            <div className="w-16 h-16 rounded-full border-2 border-dashed border-white flex items-center justify-center mb-2">
              <div className="w-4 h-4 bg-white rounded-full"></div>
            </div>
            <span className="text-xs font-bold tracking-widest uppercase">Look</span>
          </div>

          {/* Action Buttons */}
          <div className="absolute bottom-10 right-10 flex gap-4 pointer-events-none">
            {/* Jump Button Area */}
            <div className="w-20 h-20 rounded-full bg-white/10 border-2 border-white/30 flex items-center justify-center backdrop-blur-sm">
              <ArrowUpCircle size={32} className="text-white/70" />
            </div>
            
            {/* Fire Button Area */}
            <div className="w-20 h-20 rounded-full bg-red-500/20 border-2 border-red-500/50 flex items-center justify-center backdrop-blur-sm">
              <Crosshair size={32} className="text-red-500/70" />
            </div>
          </div>
        </>
      )}

      {/* Zone Warning */}
      {uiState.zoneRadius < state.current.mapSize / 2 && !uiState.gameOver && (
        <div className="absolute top-24 left-1/2 -translate-x-1/2 text-blue-400 font-bold tracking-widest animate-pulse pointer-events-none text-sm md:text-base whitespace-nowrap">
          SAFE ZONE IS SHRINKING
        </div>
      )}

      {/* Game Over / Victory Screen */}
      {uiState.gameOver && (
        <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center pointer-events-auto">
          <div className="text-center animate-in zoom-in duration-300">
            {uiState.victory ? (
              <>
                <div className="flex justify-center mb-6">
                  <Trophy size={80} className="text-yellow-400 drop-shadow-[0_0_30px_rgba(250,204,21,0.5)]" />
                </div>
                <h1 className="text-5xl md:text-6xl font-black text-transparent bg-clip-text bg-gradient-to-b from-yellow-300 to-yellow-600 mb-4 drop-shadow-lg">
                  BOOYAH!
                </h1>
                <p className="text-lg md:text-xl text-yellow-100/80 mb-8">You are the last survivor.</p>
              </>
            ) : (
              <>
                <h1 className="text-5xl md:text-6xl font-black text-red-500 mb-4 tracking-widest drop-shadow-[0_0_20px_rgba(239,68,68,0.5)]">
                  ELIMINATED
                </h1>
                <p className="text-lg md:text-xl text-red-200/60 mb-8">Better luck next time.</p>
              </>
            )}
            
            <div className="flex justify-center gap-8 mb-12 text-white">
              <div className="text-center">
                <div className="text-4xl font-bold mb-1">{uiState.kills}</div>
                <div className="text-xs md:text-sm text-zinc-500 uppercase tracking-widest">Total Kills</div>
              </div>
              <div className="text-center">
                <div className="text-4xl font-bold mb-1">#{uiState.alive}</div>
                <div className="text-xs md:text-sm text-zinc-500 uppercase tracking-widest">Rank</div>
              </div>
            </div>

            <button 
              onClick={() => window.location.reload()}
              className="px-8 py-4 bg-white text-black font-bold text-lg rounded-full hover:bg-zinc-200 transition-colors hover:scale-105 active:scale-95"
            >
              PLAY AGAIN
            </button>
          </div>
        </div>
      )}

      {/* Portrait Lock Overlay */}
      {uiState.isPortrait && uiState.isMobile && (
        <div className="absolute inset-0 bg-zinc-950 z-[999] flex flex-col items-center justify-center text-white p-8 text-center">
          <Smartphone size={80} className="animate-pulse mb-6 rotate-90 text-blue-500" />
          <h2 className="text-3xl font-black mb-4 text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-blue-600">ফোনটি ঘোরান</h2>
          <p className="text-zinc-300 text-lg mb-2">গেমটি খেলতে আপনার ফোনটি ল্যান্ডস্কেপ (আড়াআড়ি) মোডে ধরুন।</p>
          <p className="text-zinc-500 text-sm">Please rotate your device to landscape mode.</p>
        </div>
      )}
    </div>
  );
}
