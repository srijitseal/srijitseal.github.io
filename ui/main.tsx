/* React components: the heading of each page, the globe of cell images and the
   menu highlight. The page is complete without them; each one takes over markup
   that is already there. */
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import InfiniteMenu from './components/InfiniteMenu';
import VariableProximity from './components/VariableProximity';
import { AnimatedBackground } from './components/animated-background';

type Field = { id: string; compound: string; text: string; image: string };
type Data = { name: string; fields: Field[] };

const data: Data | null = JSON.parse(document.getElementById('ui-data')?.textContent || 'null');

/* The viewer in the dialog belongs to static/js/cells.js. It starts when it becomes visible. */
function openCloser(id: string) {
  const dialog = document.getElementById('closer') as HTMLDialogElement | null;
  if (!dialog) return;
  dialog.dispatchEvent(new CustomEvent('field', { detail: id }));
  dialog.showModal();
}

function Globe({ fields }: { fields: Field[] }) {
  const items = useMemo(() => fields.map((f) => ({ image: f.image, title: f.compound })), [fields]);
  const [active, setActive] = useState(0);
  const field = fields[active % fields.length];
  return (
    <>
      <InfiniteMenu items={items} count={52} tileSize={1.55} zoom={0.84} roundness={1} grayscale={false} dim={0} pullBack={0.05}
        autoplay={0} drift={0.16} showInfo={false} theme="dark" onActiveChange={(_, i) => setActive(i)}
        onItemClick={(_, i) => openCloser(fields[i % fields.length].id)} />
      <button type="button" className="globe-caption" onClick={() => openCloser(field.id)}>
        <strong>{field.compound}</strong><span>Look closer</span>
      </button>
    </>
  );
}

function Nav({ links }: { links: { id: string; href: string; label: string }[] }) {
  const page = () => document.body.dataset.page || 'home';
  const [current, setCurrent] = useState(page() === 'home' ? 'top' : page());
  useEffect(() => {
    const sections = links.slice(1).filter((l) => l.href.startsWith('#')).map((l) => document.getElementById(l.id)).filter((x): x is HTMLElement => !!x);
    const find = () => {
      if (page() !== 'home') { setCurrent(page()); return; }
      const line = window.innerHeight * 0.3;
      let id = 'top';
      for (const s of sections) if (s.getBoundingClientRect().top <= line) id = s.id;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4 && sections.length) id = sections[sections.length - 1].id;
      setCurrent(id);
    };
    find();
    addEventListener('scroll', find, { passive: true });
    addEventListener('resize', find);
    return () => { removeEventListener('scroll', find); removeEventListener('resize', find); };
  }, [links]);
  useEffect(() => {
    // On a phone the menu is a strip that slides sideways. Keep the current section in view.
    const nav = document.querySelector<HTMLElement>('[data-ui="nav"]');
    const a = nav?.querySelector<HTMLElement>(`[data-id="${current}"]`);
    if (nav && a) nav.scrollTo({ left: a.offsetLeft - nav.clientWidth / 2 + a.offsetWidth / 2, behavior: 'smooth' });
  }, [current]);
  return (
    <AnimatedBackground defaultValue={current} className="nav-glow" transition={{ type: 'spring', bounce: 0.15, duration: 0.5 }}>
      {links.map((l) => <a key={l.id} data-id={l.id} className={l.id === 'top' ? 'brand' : ''} href={l.href} aria-current={current === l.id ? 'true' : undefined}>{l.label}</a>)}
    </AnimatedBackground>
  );
}

{
  const name = document.querySelector<HTMLElement>('[data-ui="name"]:not([hidden] *)');
  if (name && window.matchMedia('(hover: hover)').matches && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    createRoot(name).render(
      <VariableProximity label={name.textContent || ''} radius={260} falloff="gaussian" smoothing={0.3}
        fromFontVariationSettings="'wght' 540, 'wdth' 100" toFontVariationSettings="'wght' 800, 'wdth' 125" />,
    );
  }
  const globe = document.querySelector<HTMLElement>('[data-ui="globe"]');
  if (globe && data && data.fields.length && document.createElement('canvas').getContext('webgl2')) {
    createRoot(globe).render(<Globe fields={data.fields} />);
  }
  const nav = document.querySelector<HTMLElement>('[data-ui="nav"]');
  if (nav) {
    const links = Array.from(nav.querySelectorAll('a')).map((a) => ({ id: a.dataset.id || '', href: a.getAttribute('href') || '', label: a.textContent || '' }));
    createRoot(nav).render(<Nav links={links} />);
  }
}
