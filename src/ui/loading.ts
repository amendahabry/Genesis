// The loading screen: shown while a world is made or restored. It names the steps as they run
// (each label is the work actually being done) and lets the page paint between them.

let box: HTMLElement | null = null;

const paint = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

function ensure() {
  if (box) return box;
  box = document.createElement('div');
  box.id = 'loading';
  box.setAttribute('role', 'status');
  box.setAttribute('aria-live', 'polite');
  box.innerHTML = '<div class="ld-inner"><div class="ld-mark">✦</div><h2 class="ld-title"></h2><div class="ld-sub muted small"></div><ol class="ld-steps"></ol><div class="ld-bar"><i></i></div></div>';
  document.body.appendChild(box);
  return box;
}

/**
 * Runs the steps in order behind the loading screen. Returns false (and hides the screen) if
 * `current()` turns false between steps: another load overtook this one.
 */
export async function loading(title: string, sub: string, steps: [string, () => void | Promise<void>][], current: () => boolean): Promise<boolean> {
  const b = ensure();
  b.querySelector('.ld-title')!.textContent = title;
  b.querySelector('.ld-sub')!.textContent = sub;
  const list = b.querySelector('.ld-steps')!;
  list.innerHTML = steps.map(([l]) => `<li>${l.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</li>`).join('');
  const bar = b.querySelector('.ld-bar i') as HTMLElement;
  bar.style.width = '0%';
  b.classList.remove('out');
  b.classList.add('on');
  try {
    for (let i = 0; i < steps.length; i++) {
      list.children[i].classList.add('now');
      await paint();
      if (!current()) { hideLoading(); return false; }
      await steps[i][1]();
      list.children[i].classList.remove('now');
      list.children[i].classList.add('done');
      bar.style.width = `${Math.round(((i + 1) / steps.length) * 100)}%`;
    }
    await paint();
  } catch (e) {
    hideLoading();
    throw e;
  }
  if (!current()) { hideLoading(); return false; }
  b.classList.add('out');
  setTimeout(() => { if (b.classList.contains('out')) b.classList.remove('on', 'out'); }, 650);
  return true;
}

export function hideLoading() { box?.classList.remove('on', 'out'); }
