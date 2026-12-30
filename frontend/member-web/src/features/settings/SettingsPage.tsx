import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/providers/authContext';
import { friendsApi } from '../friends/api/friendsApi';
import type { BlockedUser } from '../friends/types';

type SettingsSection = 'appearance' | 'chat' | 'notifications' | 'privacy' | 'account';
type ThemeMode = 'light' | 'dark' | 'system';
type TextSize = 'small' | 'medium' | 'large';

const ACCENT_THEMES = [
  { id: 'teal-amber', name: 'Teal Amber', color: '#0d9488' },
  { id: 'ocean', name: 'Ocean', color: '#0284c7' },
  { id: 'forest', name: 'Forest', color: '#16a34a' },
  { id: 'rose', name: 'Rose', color: '#e11d48' },
  { id: 'violet', name: 'Violet', color: '#7c3aed' },
  { id: 'graphite', name: 'Graphite', color: '#475569' },
] as const;

const BUBBLE_COLORS = ['#0d9488', '#0284c7', '#16a34a', '#e11d48', '#7c3aed', '#334155'];
const WALLPAPERS = [
  { id: 'none', name: 'Plain', bg: 'var(--cu-color-surface)' },
  { id: 'soft-teal', name: 'Soft Teal', bg: 'rgba(13, 148, 136, 0.08)' },
  { id: 'warm-sand', name: 'Warm Sand', bg: 'rgba(245, 158, 11, 0.09)' },
  { id: 'slate', name: 'Slate', bg: 'rgba(71, 85, 105, 0.1)' },
];

const PREFS_KEY = 'circleup:preferences:v1';

interface UserPrefs {
  mode: ThemeMode;
  accent: string;
  textSize: TextSize;
  bubbleColor: string;
  wallpaper: string;
  enterToSend: boolean;
  showLastSeen: boolean;
  readReceipts: boolean;
}

const DEFAULT_PREFS: UserPrefs = {
  mode: 'system',
  accent: 'teal-amber',
  textSize: 'medium',
  bubbleColor: '#0d9488',
  wallpaper: 'none',
  enterToSend: true,
  showLastSeen: true,
  readReceipts: true,
};

function loadPrefs(): UserPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<UserPrefs>) };
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PREFS;
}

export function SettingsPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [section, setSection] = useState<SettingsSection>('appearance');
  const [prefs, setPrefs] = useState<UserPrefs>(loadPrefs);
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
      const root = document.documentElement;
      const accentObj = ACCENT_THEMES.find((t) => t.id === prefs.accent) ?? ACCENT_THEMES[0];
      root.style.setProperty('--cu-color-primary', accentObj.color);
      root.style.setProperty('--cu-primary', accentObj.color);
      root.style.setProperty('--cu-color-accent', accentObj.color);
      root.style.setProperty('--cu-color-primary-hover', `color-mix(in srgb, ${accentObj.color} 85%, #000000)`);
      root.style.setProperty('--cu-color-primary-soft', `color-mix(in srgb, ${accentObj.color} 14%, transparent)`);
      root.dataset.textSize = prefs.textSize;
      if (prefs.mode === 'dark' || prefs.mode === 'light') {
        root.dataset.theme = prefs.mode;
      } else {
        const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
        root.dataset.theme = prefersDark ? 'dark' : 'light';
      }
      const tShow = window.setTimeout(() => setSavedNotice(true), 0);
      const tHide = window.setTimeout(() => setSavedNotice(false), 1800);
      return () => {
        window.clearTimeout(tShow);
        window.clearTimeout(tHide);
      };
    } catch {
      return undefined;
    }
  }, [prefs]);

  useEffect(() => {
    if (section !== 'privacy') return;
    friendsApi.listBlocked().then(setBlocked).catch(() => setBlocked([]));
  }, [section]);

  const activeWallpaper = WALLPAPERS.find((w) => w.id === prefs.wallpaper)?.bg ?? WALLPAPERS[0].bg;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Settings</h1>
        {savedNotice && (
          <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--cu-color-primary)' }}>
            Saved
          </span>
        )}
      </header>

      <div className="cu-settings">
        <nav className="cu-settings__nav" aria-label="Settings sections">
          {(
            [
              ['appearance', 'Appearance'],
              ['chat', 'Chat'],
              ['notifications', 'Notifications'],
              ['privacy', 'Privacy & safety'],
              ['account', 'Account'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={section === id ? 'cu-active' : undefined}
              onClick={() => setSection(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        <section className="cu-settings__panel">
          {section === 'appearance' && (
            <>
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Appearance</h2>
              <div>
                <strong style={{ fontSize: '0.85rem' }}>Theme mode</strong>
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.45rem', flexWrap: 'wrap' }}>
                  {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`cu-btn cu-btn--sm ${prefs.mode === m ? 'cu-btn--primary' : 'cu-btn--secondary'}`}
                      onClick={() => setPrefs((p) => ({ ...p, mode: m }))}
                    >
                      {m.charAt(0).toUpperCase() + m.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <strong style={{ fontSize: '0.85rem' }}>Accent color</strong>
                <div className="cu-swatch-grid" style={{ marginTop: '0.45rem' }}>
                  {ACCENT_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`cu-swatch${prefs.accent === t.id ? ' cu-swatch--active' : ''}`}
                      onClick={() => setPrefs((p) => ({ ...p, accent: t.id }))}
                    >
                      <span className="cu-swatch__dot" style={{ background: t.color }} />
                      <span>{t.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <strong style={{ fontSize: '0.85rem' }}>Text size</strong>
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.45rem' }}>
                  {(['small', 'medium', 'large'] as TextSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      className={`cu-btn cu-btn--sm ${prefs.textSize === sz ? 'cu-btn--primary' : 'cu-btn--secondary'}`}
                      onClick={() => setPrefs((p) => ({ ...p, textSize: sz }))}
                    >
                      {sz.charAt(0).toUpperCase() + sz.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {section === 'chat' && (
            <>
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Chat</h2>
              <div>
                <strong style={{ fontSize: '0.85rem' }}>My bubble color</strong>
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.45rem', flexWrap: 'wrap' }}>
                  {BUBBLE_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Bubble color ${c}`}
                      onClick={() => setPrefs((p) => ({ ...p, bubbleColor: c }))}
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: '999px',
                        background: c,
                        border: prefs.bubbleColor === c ? '3px solid #111827' : '2px solid transparent',
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <strong style={{ fontSize: '0.85rem' }}>Wallpaper</strong>
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.45rem', flexWrap: 'wrap' }}>
                  {WALLPAPERS.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      className={`cu-btn cu-btn--sm ${prefs.wallpaper === w.id ? 'cu-btn--primary' : 'cu-btn--secondary'}`}
                      onClick={() => setPrefs((p) => ({ ...p, wallpaper: w.id }))}
                    >
                      {w.name}
                    </button>
                  ))}
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={prefs.enterToSend}
                  onChange={(e) => setPrefs((p) => ({ ...p, enterToSend: e.target.checked }))}
                />
                Press Enter to send messages
              </label>

              {/* Live preview */}
              <div className="cu-chat-preview" style={{ background: activeWallpaper }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, opacity: 0.7 }}>LIVE PREVIEW</span>
                <div style={{ alignSelf: 'flex-start', padding: '0.45rem 0.75rem', borderRadius: '0.8rem', background: 'var(--cu-color-surface)', border: '1px solid var(--cu-color-border)', fontSize: '0.86rem' }}>
                  Are we still meeting at 6?
                </div>
                <div style={{ alignSelf: 'flex-end', padding: '0.45rem 0.75rem', borderRadius: '0.8rem', background: prefs.bubbleColor, color: '#ffffff', fontSize: '0.86rem' }}>
                  Yes! See you soon.
                </div>
              </div>
            </>
          )}

          {section === 'notifications' && (
            <>
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Notifications</h2>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--cu-color-text-muted)' }}>
                Manage your notification preferences and history on the Notifications page.
              </p>
              <Link to="/notifications" className="cu-btn cu-btn--primary cu-btn--sm" style={{ alignSelf: 'flex-start' }}>
                Open Notification preferences
              </Link>
            </>
          )}

          {section === 'privacy' && (
            <>
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Privacy & safety</h2>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={prefs.showLastSeen}
                  onChange={(e) => setPrefs((p) => ({ ...p, showLastSeen: e.target.checked }))}
                />
                Show my online & last seen status
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={prefs.readReceipts}
                  onChange={(e) => setPrefs((p) => ({ ...p, readReceipts: e.target.checked }))}
                />
                Send read receipts
              </label>
              <div>
                <strong style={{ fontSize: '0.85rem' }}>Blocked users ({blocked.length})</strong>
                {blocked.length === 0 ? (
                  <p style={{ margin: '0.25rem 0 0', fontSize: '0.84rem', color: 'var(--cu-color-text-muted)' }}>
                    You haven't blocked anyone.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.4rem' }}>
                    {blocked.map((b) => (
                      <div key={b.userId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.88rem' }}>{b.fullName || 'CircleUp Member'}</span>
                        <button
                          type="button"
                          className="cu-btn cu-btn--secondary cu-btn--sm"
                          onClick={() => {
                            void friendsApi.unblockUser(b.userId).then(() => {
                              setBlocked((prev) => prev.filter((x) => x.userId !== b.userId));
                            });
                          }}
                        >
                          Unblock
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <Link to="/reports" style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--cu-color-primary)' }}>
                View My Reports →
              </Link>
            </>
          )}

          {section === 'account' && (
            <>
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Account</h2>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--cu-color-text-muted)' }}>
                Signed in as <strong>{user?.email}</strong>
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <Link to="/profile" className="cu-btn cu-btn--secondary cu-btn--sm">
                  Edit profile
                </Link>
                <Link to="/forgot-password" className="cu-btn cu-btn--secondary cu-btn--sm">
                  Change password
                </Link>
                <button
                  type="button"
                  className="cu-btn cu-btn--danger cu-btn--sm"
                  onClick={() => {
                    void logout().finally(() => navigate('/login', { replace: true }));
                  }}
                >
                  Sign out
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
