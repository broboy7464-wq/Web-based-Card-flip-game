// script.js — final robust version (pointer/touch/click safe)
(function(){
  'use strict';
  window.addEventListener('DOMContentLoaded', initApp);

  function initApp(){
    // config
    const cardThemes = {
      fruits: ['🍎','🍌','🍇','🍒','🍋','🍉','🍍','🥝','🍓','🍑','🥥','🥑','🍆','🌽','🥕'],
      animals: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵'],
      sports: ['⚽','🏀','🏈','⚾','🎾','🏐','🏉','🥏','🎱','🏓','🏸','🥅','⛳','🏒','🏑']
    };
    const difficulties = {
      easy:{rows:3,cols:4,pairs:6,time:30},
      normal:{rows:4,cols:4,pairs:8,time:45},
      hard:{rows:5,cols:4,pairs:10,time:60}
    };

    // state
    let currentDifficulty = 'normal';
    let currentCardTheme = 'fruits';
    let usingDaily = false;
    let flippedCards = [];
    let matchedPairs = 0;
    let totalPairs = 0;
    let lockBoard = false;
    let timer = null;
    let timeLeft = 0;
    let initialTime = 0;
    let flipCount = 0;
    let wrongCount = 0;
    let gameActive = false;
    let audioCtx = null;
    let soundOn = (localStorage.getItem('memory-sound') !== 'off');

    // DOM
    const $ = id => document.getElementById(id);
    const board = $('game-board');
    const timerSpan = $('timer');
    const flipCounterSpan = $('flip-counter');
    const bestScoreSpan = $('best-score');
    const victoryModal = $('victory-modal');
    const gameOverModal = $('game-over-modal');
    const finalTimeSpan = $('final-time');
    const timerBarFill = $('timer-bar-fill');
    const soundToggleBtn = $('sound-toggle');
    const refreshBtn = $('refresh-btn');

    if(!board || !timerSpan || !flipCounterSpan){
      console.warn('Required elements missing — check your HTML.');
      return;
    }

    // audio & vib
    function initAudio(){ if(!audioCtx){ try{ audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }catch(e){ audioCtx = null; } } if(audioCtx && audioCtx.state==='suspended') audioCtx.resume(); }
    function playTone(f,t,d){ if(!soundOn || !audioCtx) return; try{ const o=audioCtx.createOscillator(), g=audioCtx.createGain(); o.type=t; o.frequency.value=f; o.connect(g); g.connect(audioCtx.destination); o.start(); g.gain.exponentialRampToValueAtTime(0.00001, audioCtx.currentTime + d); o.stop(audioCtx.currentTime + d); }catch(e){} }
    const sounds = { flip:()=>playTone(300,'sine',0.05), match:()=>{playTone(600,'sine',0.08); setTimeout(()=>playTone(900,'triangle',0.12),120);}, wrong:()=>playTone(150,'sawtooth',0.25), win:()=>[400,500,600,800].forEach((f,i)=>setTimeout(()=>playTone(f,'square',0.18),i*160)), lose:()=>[300,200,100].forEach((f,i)=>setTimeout(()=>playTone(f,'sawtooth',0.25),i*200)) };
    function vibrate(v){ try{ if(navigator.vibrate) navigator.vibrate(v); }catch(e){} }

    // utils
    function shuffle(a){ for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }
    function seededShuffle(arr,seed){ function m32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; } const rnd=m32(seed|0); const c=arr.slice(); for(let i=c.length-1;i>0;i--){ const j=Math.floor(rnd()*(i+1)); [c[i],c[j]]=[c[j],c[i]]; } return c; }

    // stats + UI
    function updateStats(){ timerSpan.textContent = `${timeLeft}s`; flipCounterSpan.textContent = flipCount; const b = localStorage.getItem(`memory-best-${currentDifficulty}`); bestScoreSpan.textContent = b ? b : '-'; updateTimerBar(); }
    function updateTimerBar(){ if(!initialTime || !timerBarFill) return; const pct = Math.max(0, (timeLeft/initialTime)*100); timerBarFill.style.width = pct + '%'; if(pct>50) timerBarFill.style.background = 'linear-gradient(90deg,#19d3da,#4facfe)'; else if(pct>20) timerBarFill.style.background = 'linear-gradient(90deg,#ffd166,#ff9a5a)'; else timerBarFill.style.background = 'linear-gradient(90deg,#ff5e62,#ff4449)'; }
    function startTimer(){ if(timer) clearInterval(timer); timer = setInterval(()=>{ if(timeLeft>0){ timeLeft--; updateStats(); if(timeLeft<=10) timerSpan.style.color = '#ff5e62'; } else { clearInterval(timer); gameLost(); } }, 1000); }

    // leaderboard & achievements
    function loadLB(diff){ try{ const r=localStorage.getItem(`memory-leaderboard-${diff}`); return r?JSON.parse(r):[]; }catch(e){return[];} }
    function saveLB(diff,e){ const l=loadLB(diff); l.push(e); l.sort((a,b)=> a.flips!==b.flips? a.flips-b.flips: b.timeLeft-a.timeLeft); localStorage.setItem(`memory-leaderboard-${diff}`, JSON.stringify(l.slice(0,5))); }
    function renderLB(diff){ const box=$('leaderboard'), ol=$('leaderboard-list'); if(!box||!ol) return; const list=loadLB(diff); ol.innerHTML=''; if(!list||!list.length){ box.classList.add('hidden'); return; } list.forEach((it,i)=>{ const d=new Date(it.when||Date.now()); const li=document.createElement('li'); li.textContent = `${i+1}. Flips:${it.flips} — Time:${it.timeLeft}s — ${d.getDate()}/${d.getMonth()+1}`; ol.appendChild(li); }); box.classList.remove('hidden'); }

    const achDefs = [
      {id:'no-wrongs', title:'Perfect! No wrong flips', check:s=>s.wrongCount===0},
      {id:'fast-win', title:'Speedster - >=50% time left', check:s=>s.timeLeft>=Math.ceil(s.initialTime/2)},
      {id:'low-flips', title:'Sharp Mind - under 10 flips', check:s=>s.flipCount<=Math.max(10,s.totalPairs*1.2)}
    ];
    function unlockAchievements(ctx){ try{ const unlocked=[]; const stored=JSON.parse(localStorage.getItem('memory-achievements')||'{}'); achDefs.forEach(d=>{ if(d.check(ctx) && !stored[d.id]){ stored[d.id]=true; unlocked.push(d.title);} }); localStorage.setItem('memory-achievements', JSON.stringify(stored)); return unlocked; }catch(e){return[]} }
    function renderAchievements(list){ const box=$('achievements'), ul=$('achievements-list'); if(!box||!ul) return; if(!list||!list.length){ box.classList.add('hidden'); return;} ul.innerHTML=''; list.forEach(t=>{ const li=document.createElement('li'); li.textContent=t; ul.appendChild(li); }); box.classList.remove('hidden'); }

    // UI helpers (also exposed)
    function toggleSound(){ soundOn = !soundOn; localStorage.setItem('memory-sound', soundOn?'on':'off'); if(soundToggleBtn) soundToggleBtn.textContent = soundOn ? '🔊' : '🔇'; if(soundOn) initAudio(); }
    function setCardTheme(t){ currentCardTheme = t; document.querySelectorAll('.theme-btn').forEach(b=>b.classList.remove('active-theme')); document.querySelectorAll('.theme-btn').forEach(b=>{ if(b.dataset.theme===t) b.classList.add('active-theme'); }); restartGame(); }
    function setUITheme(name){ document.body.classList.remove('theme-neon','theme-pink'); if(name==='neon') document.body.classList.add('theme-neon'); if(name==='pink') document.body.classList.add('theme-pink'); document.querySelectorAll('.ui-btn').forEach(b=>b.classList.remove('active-ui')); document.querySelectorAll('.ui-btn').forEach(b=>{ if(b.dataset.ui===name) b.classList.add('active-ui'); }); }
    function toggleDaily(){ usingDaily = !usingDaily; const btn = $('daily-btn'); if(btn){ if(usingDaily){ btn.classList.add('active-mode'); btn.textContent='Daily ✓'; } else { btn.classList.remove('active-mode'); btn.textContent='Daily'; } } restartGame(); }
    function setDifficulty(level){ currentDifficulty = level; document.querySelectorAll('.btn-group > button').forEach(b=>b.classList.remove('active-mode')); document.querySelectorAll('.btn-group > button').forEach(b=>{ if(b.dataset.diff===level) b.classList.add('active-mode'); }); restartGame(); }
    function closeVictory(){ if(victoryModal) victoryModal.classList.add('hidden'); }

    // expose to window
    window.toggleSound = toggleSound;
    window.setCardTheme = setCardTheme;
    window.setUITheme = setUITheme;
    window.toggleDaily = toggleDaily;
    window.setDifficulty = setDifficulty;
    window.restartGame = restartGame;
    window.closeVictory = closeVictory;

    // attach UI listeners (robust)
    document.querySelectorAll('.btn-group > button[data-diff]').forEach(b=> b.addEventListener('click', ()=> setDifficulty(b.dataset.diff)) );
    document.querySelectorAll('.theme-btn').forEach(b=> b.addEventListener('click', ()=> setCardTheme(b.dataset.theme)) );
    document.querySelectorAll('.ui-btn').forEach(b=> b.addEventListener('click', ()=> setUITheme(b.dataset.ui)) );
    const dailyBtn = $('daily-btn'); if(dailyBtn) dailyBtn.addEventListener('click', toggleDaily);
    if(soundToggleBtn) soundToggleBtn.addEventListener('click', toggleSound);
    if(refreshBtn) refreshBtn.addEventListener('click', restartGame);

    // core
    function restartGame(){
      initAudio();
      gameActive=false;
      if(timer) clearInterval(timer);
      const cfg = difficulties[currentDifficulty] || difficulties.normal;
      timeLeft = cfg.time; initialTime = cfg.time;
      flipCount = 0; wrongCount = 0; matchedPairs = 0; flippedCards = []; lockBoard = false;
      if(victoryModal) victoryModal.classList.add('hidden');
      if(gameOverModal) gameOverModal.classList.add('hidden');
      if(timerSpan) timerSpan.style.color = '#fff';
      updateStats();
      buildBoard();
    }

    function buildBoard(){
      board.innerHTML = '';
      const cfg = difficulties[currentDifficulty] || difficulties.normal;
      totalPairs = cfg.pairs;
      board.style.gridTemplateColumns = `repeat(${cfg.cols}, 1fr)`;
      let src = (cardThemes[currentCardTheme] || cardThemes.fruits).slice(0, cfg.pairs);
      if(usingDaily){ const seed = parseInt(new Date().toISOString().slice(0,10).split('-').join(''))||Date.now(); src = seededShuffle(cardThemes[currentCardTheme]||cardThemes.fruits, seed).slice(0, cfg.pairs); }
      const deck = shuffle([...src, ...src]);

      deck.forEach((emoji)=>{
        const card = document.createElement('div');
        card.className = 'card';
        card.dataset.emoji = emoji;
        card.innerHTML = `<div class="front"></div><div class="back">${emoji}</div>`;
        card.tabIndex = 0;
        // clicks / pointer / touch
        card.addEventListener('click', cardClick);
        card.addEventListener('pointerup', (e)=>{ /* don't block default scrolling here */ cardClick.call(card, e); });
        card.addEventListener('touchend', (e)=>{ e.preventDefault && e.preventDefault(); cardClick.call(card, e); }, {passive:false});
        card.addEventListener('keydown', (e)=>{ if(e.key==='Enter' || e.key===' '){ e.preventDefault(); cardClick.call(card, e); }});
        card.classList.add('flip'); // initial peek
        board.appendChild(card);
      });

      // delegated fallback
      if(!board._delegation){
        board._delegation = true;
        board.addEventListener('click', (e)=>{ const c = e.target.closest && e.target.closest('.card'); if(c && !c.classList.contains('flip')) cardClick.call(c, e); });
        board.addEventListener('pointerup', (e)=>{ const c = e.target.closest && e.target.closest('.card'); if(c && !c.classList.contains('flip')) cardClick.call(c, e); });
        board.addEventListener('touchend', (e)=>{ const c = e.target.closest && e.target.closest('.card'); if(c && !c.classList.contains('flip')) { e.preventDefault && e.preventDefault(); cardClick.call(c, e); } }, {passive:false});
      }

      lockBoard = true;
      setTimeout(()=>{ document.querySelectorAll('.card').forEach(c=>c.classList.remove('flip')); lockBoard=false; gameActive=true; startTimer(); }, 1200);
    }

    function cardClick(e){
      if(lockBoard || !gameActive) return;
      if(this.classList.contains('flip')) return;
      this.classList.add('flip','glow');
      setTimeout(()=> this.classList.remove('glow'), 380);
      initAudio(); sounds.flip(); vibrate(20);
      flippedCards.push(this);
      if(flippedCards.length===2){
        flipCount++; updateStats();
        checkMatch();
      }
    }

    function checkMatch(){
      const [a,b] = flippedCards;
      if(!a || !b){ flippedCards=[]; return; }
      const match = a.dataset.emoji === b.dataset.emoji;
      if(match){
        sounds.match(); vibrate(40);
        a.removeAttribute('tabindex'); b.removeAttribute('tabindex');
        flippedCards = []; matchedPairs++; if(matchedPairs===totalPairs) win();
      } else {
        wrongCount++; lockBoard=true; sounds.wrong(); vibrate([30,20,30]);
        setTimeout(()=>{ a.classList.remove('flip'); b.classList.remove('flip'); flippedCards=[]; lockBoard=false; }, 850);
      }
    }

    function win(){
      if(timer) clearInterval(timer);
      gameActive=false;
      sounds.win(); createConfetti(); createEmojiRain();
      const best = localStorage.getItem(`memory-best-${currentDifficulty}`);
      if(!best || flipCount < parseInt(best)) localStorage.setItem(`memory-best-${currentDifficulty}`, flipCount);
      saveLB(currentDifficulty, {flips:flipCount, timeLeft:timeLeft, when:Date.now()});
      renderLB(currentDifficulty);
      const unlocked = unlockAchievements({ wrongCount, timeLeft, initialTime, flipCount, totalPairs });
      renderAchievements(unlocked);
      if(finalTimeSpan) finalTimeSpan.textContent = timeLeft;
      if(victoryModal) victoryModal.classList.remove('hidden');
    }

    function gameLost(){
      gameActive=false; lockBoard=true; sounds.lose(); vibrate([80,40]);
      if(gameOverModal) gameOverModal.classList.remove('hidden');
    }

    function createConfetti(){ for(let i=0;i<40;i++){ const c=document.createElement('div'); c.className='confetti'; c.style.left=Math.random()*100+'vw'; c.style.background=`hsl(${Math.random()*360},100%,50%)`; c.style.width=(6+Math.random()*8)+'px'; c.style.height=(6+Math.random()*8)+'px'; c.style.animationDuration=(2+Math.random()*3)+'s'; document.body.appendChild(c); setTimeout(()=>c.remove(),5200); } }
    function createEmojiRain(){ try{ const emojis=(cardThemes[currentCardTheme]||cardThemes.fruits).slice(0,6); for(let i=0;i<20;i++){ const e=document.createElement('div'); e.className='emoji-rain'; e.textContent=emojis[Math.floor(Math.random()*emojis.length)]; e.style.left=Math.random()*100+'vw'; e.style.top='-10vh'; e.style.animationDuration=(2+Math.random()*3)+'s'; document.body.appendChild(e); setTimeout(()=>e.remove(),5200); } }catch(e){} }

    // init UI listeners state
    (function uiInit(){
      if(soundToggleBtn) soundToggleBtn.textContent = soundOn ? '🔊' : '🔇';
      document.querySelectorAll('.theme-btn').forEach(b=> b.classList.remove('active-theme'));
      document.querySelectorAll('.theme-btn').forEach(b=>{ if(b.dataset.theme===currentCardTheme) b.classList.add('active-theme'); });
      document.querySelectorAll('.ui-btn').forEach(b=> b.classList.remove('active-ui'));
      document.querySelectorAll('.ui-btn').forEach(b=>{ if(b.dataset.ui==='default') b.classList.add('active-ui'); });
    })();

    // start
    restartGame();
  } // initApp
})(); // IIFE