/* walkthrough.jsx — AI-presenter navigation walkthrough ("video"). */

const WT_SCENES = [
  { icon: 'sparkle', title: 'Welcome to the People Portal', cap: 'Hi there — I’m Riley. Welcome to Pure Dental.', say: '[Warm and welcoming] Hi there... I’m Riley. Welcome to Pure Dental. Let me show you around. It’ll only take a minute.' },
  { icon: 'grid', title: 'Your dashboard', cap: 'Your home base — it adapts to your role.', say: '[Clear and instructional] This is your dashboard. Think of it as your home base. It changes based on your role... so you only see what matters to YOU.' },
  { icon: 'users', title: 'Directory', cap: 'Find any coworker’s photo, role, and contact.', say: '[Friendly] Need to find a coworker? Open the Directory. You’ll see their photo, their role, and how to reach them. Managers can open full records, too.' },
  { icon: 'calendar', title: 'Scheduling & time clock', cap: 'Drag to build shifts; clock in by location.', say: '[Clear and instructional] Building the schedule is easy. Just drag a shift onto a slot. Your team clocks in right from their phone... by location. And the hours add up on their own.' },
  { icon: 'star', title: 'Reviews & reports', cap: 'Run reviews and drag-to-build reports.', say: '[Warm] Review season? No stress. You can run reviews in just a few clicks. And to build a report... simply drag in the data you care about.' },
  { icon: 'shirt', title: 'Uniforms', cap: 'Order uniforms — the company covers your allowance.', say: '[Friendly] Clinical team? Order your uniforms right here. Pick your pieces, your fit, and your logo. We cover your allowance automatically... and anything extra is a simple payroll deduction. Your order is approved, then it goes to the vendor.' },
  { icon: 'help', title: 'Always here to help', cap: 'Tap the help icon any time, or just ask me.', say: '[Encouraging] Stuck on anything? Tap the help icon on any page. Or just ask me. That’s it... you’re ready to go. Welcome aboard!' },
];

function AIWalkthrough() {
  const [playing, setPlaying] = useState(false);
  const [i, setI] = useState(0);
  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(() => window.__rileyVoice === false);
  const voiceOn = !muted && window.__rileyVoice !== false;
  useEffect(() => {
    if (!playing) { if (typeof stopSpeak === 'function') stopSpeak(); return; }
    let advanced = false;
    const adv = () => { if (advanced) return; advanced = true; if (i < WT_SCENES.length - 1) setI(i + 1); else { setPlaying(false); if (typeof stopSpeak === 'function') stopSpeak(); } };
    let fb;
    if (voiceOn && typeof speak === 'function') { speak(WT_SCENES[i].say, { onend: adv }); fb = setTimeout(adv, 18000); }
    else { const words = WT_SCENES[i].say.replace(/\[[^\]]*\]/g, '').split(/\s+/).length; fb = setTimeout(adv, Math.max(3800, words * 360)); }
    return () => clearTimeout(fb);
  }, [playing, i]);
  useEffect(() => () => { if (typeof stopSpeak === 'function') stopSpeak(); }, []);
  const sc = WT_SCENES[i];
  const start = () => { setStarted(true); setPlaying(true); if (i >= WT_SCENES.length - 1) setI(0); };

  return (
    <div style={{ position: 'relative', aspectRatio: '16/9', borderRadius: 'var(--r-lg)', overflow: 'hidden', background: 'linear-gradient(150deg, var(--accent-strong), oklch(0.45 0.1 255))' }}>
      <div style={{ position: 'absolute', inset: 0, background: 'repeating-linear-gradient(135deg, transparent, transparent 18px, oklch(1 0 0 / 0.04) 18px, oklch(1 0 0 / 0.04) 36px)' }} />
      {!started ? (
        <button onClick={start} style={{ position: 'absolute', inset: 0, border: 'none', background: 'none', cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
          <div style={{ width: 60, height: 60, borderRadius: '50%', background: 'oklch(1 0 0 / 0.95)', display: 'grid', placeItems: 'center', boxShadow: 'var(--shadow-lg)' }}>
            <div style={{ width: 0, height: 0, borderLeft: '18px solid var(--accent-strong)', borderTop: '11px solid transparent', borderBottom: '11px solid transparent', marginLeft: 5 }} />
          </div>
          <div style={{ position: 'absolute', left: 16, bottom: 14, color: '#fff', textAlign: 'left' }}>
            {/* .eyebrow is normally var(--accent-strong), which is too dark to read on this
                hero — hence the override. Lightening the accent keeps it legible AND lets it
                follow the chosen accent, which a fixed pale blue never did. */}
            <div className="eyebrow" style={{ color: 'color-mix(in oklab, var(--accent) 45%, white)' }}>AI Walkthrough</div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 18 }}>Meet Riley — your portal guide</div>
            <div className="mono" style={{ fontSize: 11.5, opacity: 0.85, marginTop: 2 }}>~90s · narrated by Riley · 🔊 sound on</div>
          </div>
        </button>
      ) : (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 16, color: '#fff' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="wt-avatar" style={{ width: 38, height: 38, borderRadius: '50%', flex: 'none', display: 'grid', placeItems: 'center', background: 'oklch(1 0 0 / 0.18)', border: '1.5px solid oklch(1 0 0 / 0.4)' }}>
              <Icon name="sparkle" style={{ width: 19, height: 19 }} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>Riley</div>
              <div style={{ display: 'flex', gap: 3, alignItems: 'center', height: 10 }}>
                {playing ? [0, 1, 2, 3].map(b => <span key={b} className="wt-bar" style={{ width: 3, background: 'oklch(1 0 0 / 0.8)', borderRadius: 2, animationDelay: b * 0.15 + 's' }} />) : <span style={{ fontSize: 10.5, opacity: 0.7 }} className="mono">paused</span>}
              </div>
            </div>
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
              <button onClick={() => { setMuted(m => { const nm = !m; if (nm && typeof stopSpeak === 'function') stopSpeak(); else if (!nm && playing && typeof speak === 'function') speak(sc.say); return nm; }); }} title={muted ? 'Unmute Riley' : 'Mute Riley'}
                style={{ border: 'none', background: 'oklch(1 0 0 / 0.18)', color: '#fff', borderRadius: 99, width: 34, height: 34, display: 'grid', placeItems: 'center', cursor: 'pointer', flex: 'none', fontSize: 15 }}>{muted ? '🔇' : '🔊'}</button>
              <div style={{ display: 'grid', placeItems: 'center', width: 52, height: 52, borderRadius: 14, background: 'oklch(1 0 0 / 0.14)' }}>
                <Icon name={sc.icon} style={{ width: 26, height: 26 }} />
              </div>
            </div>
          </div>
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 'clamp(16px,3.5vw,20px)', marginBottom: 4 }}>{sc.title}</div>
            <p style={{ fontSize: 13, lineHeight: 1.45, opacity: 0.95, minHeight: 38 }}>{sc.cap}</p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
              <button onClick={() => setPlaying(p => !p)} style={{ border: 'none', background: 'oklch(1 0 0 / 0.2)', color: '#fff', borderRadius: 99, width: 30, height: 30, display: 'grid', placeItems: 'center', cursor: 'pointer', flex: 'none' }}>
                {playing ? <span style={{ display: 'flex', gap: 3 }}><span style={{ width: 3, height: 11, background: '#fff' }} /><span style={{ width: 3, height: 11, background: '#fff' }} /></span> : <div style={{ width: 0, height: 0, borderLeft: '9px solid #fff', borderTop: '6px solid transparent', borderBottom: '6px solid transparent', marginLeft: 2 }} />}
              </button>
              <div style={{ flex: 1, display: 'flex', gap: 4 }}>
                {WT_SCENES.map((_, k) => <div key={k} onClick={() => { setI(k); }} style={{ flex: 1, height: 4, borderRadius: 2, cursor: 'pointer', background: k <= i ? '#fff' : 'oklch(1 0 0 / 0.3)' }} />)}
              </div>
              <span className="mono" style={{ fontSize: 11, opacity: 0.8 }}>{i + 1}/{WT_SCENES.length}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

Object.assign(window, { AIWalkthrough });
