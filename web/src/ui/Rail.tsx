// The left icon rail and its one drawer (M6b Part 3). Each registered tool (tools.ts) is a rail
// button; its panel opens in the drawer. Keyboard: Tab reaches the rail, Enter opens, the drawer's
// heading takes the focus, Esc closes it and returns the focus to the rail button. Hotkeys (1, 2, 3…)
// are on each button's title.
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import { Icon } from './icons';
import { tools, type ShellCtx } from './tools';

interface Props {
  ctx: ShellCtx;
  open: string | null;
  setOpen: (id: string | null) => void;
}

export function Rail({ ctx, open, setOpen }: Props) {
  const list = tools().filter((d) => !d.available || d.available(ctx));
  const heading = useRef<HTMLHeadingElement>(null);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (open) heading.current?.focus();
    // back to the rail button, unless something else (the place bar) took the focus meanwhile
    else if (last.current && document.activeElement === document.body)
      document.getElementById(`rail-${last.current}`)?.focus();
    if (open) last.current = open;
  }, [open]);
  const tool = list.find((d) => d.id === open);
  return (
    <>
      <nav class="panel rail" aria-label={t('shell.tools')}>
        {list.map((d) => {
          const badge = d.badge?.(ctx) ?? null;
          const label = t(d.label);
          return (
            <button
              type="button"
              key={d.id}
              id={`rail-${d.id}`}
              class="rail-btn"
              aria-label={badge ? `${label} ${badge}` : label}
              aria-expanded={open === d.id}
              aria-controls="drawer"
              title={d.hotkey ? `${label} (${d.hotkey})` : label}
              onClick={() => {
                last.current = d.id;
                setOpen(open === d.id ? null : d.id);
              }}
            >
              <Icon name={d.icon} size={22} />
              {badge && (
                <span class="rail-badge" aria-hidden="true">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      {tool && (
        <section id="drawer" class="panel drawer" aria-labelledby="drawer-title">
          <header>
            <h2 id="drawer-title" tabIndex={-1} ref={heading}>
              {t(tool.label)}
            </h2>
            <button type="button" class="icon-btn" aria-label={t('info.close')} onClick={() => setOpen(null)}>
              <Icon name="close" size={16} />
            </button>
          </header>
          <div class="drawer-body">
            <tool.panel ctx={ctx} />
          </div>
        </section>
      )}
    </>
  );
}
