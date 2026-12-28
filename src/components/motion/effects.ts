import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { countText } from '../../lib/site/count-text';

gsap.registerPlugin(ScrollTrigger, SplitText);

/** Parte del recorrido horizontal en que la fila está quieta, al empezar y al terminar */
const REST = 0.06;

type Focus = (target: HTMLElement) => number | null;
type Still = { focus: Focus };

const top = (element: Element) => element.getBoundingClientRect().top;

/**
 * Convierte un tramo en escena quieta: el CSS fija su único hijo mientras se recorren `screens` pantallas.
 * Si el contenido no cabe en la pantalla (celular acostado), se queda apilado.
 */
function hold(section: HTMLElement, screens: number): HTMLElement | null {
  const stage = section.firstElementChild as HTMLElement | null;
  if (!stage || section.childElementCount !== 1 || !(screens > 0)) return null;
  section.style.setProperty('--screens', String(screens));
  section.dataset.active = '';
  if (stage.scrollHeight <= stage.clientHeight + 1) return stage;
  release(section);
  return null;
}

function release(section: HTMLElement) {
  delete section.dataset.active;
  section.style.removeProperty('--screens');
}

const range = (section: HTMLElement, stage: HTMLElement) => ({
  trigger: section,
  start: 'top top',
  end: () => `+=${section.offsetHeight - stage.offsetHeight}`,
  scrub: true,
});

/** data-pin: los pasos de cada contenedor se turnan. Un paso con `data-color` cubre al anterior; los demás se relevan. */
function pin(section: HTMLElement, stage: HTMLElement): Still {
  const steps = Array.from(stage.querySelectorAll<HTMLElement>('[data-step]'));
  const groups = Array.from(new Set(steps.map((step) => step.parentElement))).map((parent) => steps.filter((step) => step.parentElement === parent));
  const marks = groups.map((group) => {
    const count = group.length;
    const line = gsap.timeline({ defaults: { immediateRender: false } });
    group.forEach((step, index) => {
      if (step.dataset.color) {
        if (index > 0) line.fromTo(step, { clipPath: 'inset(100% 0% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 0.44, ease: 'power2.inOut', immediateRender: true }, index - 0.24);
        return;
      }
      if (index > 0) line.fromTo(step, { opacity: 0, y: 56 }, { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out', immediateRender: true }, index);
      if (index < count - 1) line.fromTo(step, { opacity: 1, y: 0 }, { opacity: 0, y: -56, duration: 0.16, ease: 'power2.in' }, index + 0.84);
    });
    line.set({}, {}, count);
    const mark = (progress: number) => {
      const current = Math.min(count - 1, Math.floor(progress * count));
      group.forEach((step, index) => step.toggleAttribute('data-current', index === current));
    };
    mark(0);
    const trigger = ScrollTrigger.create({ ...range(section, stage), animation: line, onUpdate: (self) => mark(self.progress), onRefresh: (self) => mark(self.progress) });
    return { group, trigger };
  });
  return {
    focus(target) {
      for (const { group, trigger } of marks) {
        const index = group.findIndex((step) => step.contains(target));
        if (index < 0 || group[index].hasAttribute('data-current')) continue;
        return trigger.start + ((index + 0.5) / group.length) * (trigger.end - trigger.start);
      }
      return null;
    },
  };
}

/** data-sideways: el desplazamiento vertical mueve la fila `data-track` de lado */
function sideways(section: HTMLElement, stage: HTMLElement, track: HTMLElement): Still {
  const distance = () => Math.max(0, track.offsetWidth - section.clientWidth);
  const line = gsap.timeline();
  line.fromTo(track, { x: 0 }, { x: () => -distance(), duration: 1, ease: 'none' }, REST).set({}, {}, 1 + REST * 2);
  const trigger = ScrollTrigger.create({ ...range(section, stage), animation: line, invalidateOnRefresh: true });
  return {
    focus(target) {
      if (!track.contains(target)) return null;
      const { left, right } = target.getBoundingClientRect();
      if (left >= 0 && right <= section.clientWidth) return null;
      const center = (left + right) / 2 - track.getBoundingClientRect().left;
      const x = gsap.utils.clamp(0, distance(), center - section.clientWidth / 2);
      return trigger.start + ((REST + x / distance()) / (1 + REST * 2)) * (trigger.end - trigger.start);
    },
  };
}

/** data-expand: la foto crece desde un marco hasta llenar la pantalla. Dentro de una escena quieta, durante su primera pantalla. */
function expand(photo: HTMLElement) {
  const section = photo.closest<HTMLElement>('[data-pin][data-active]');
  const scrollTrigger: ScrollTrigger.Vars = section
    ? { trigger: section, start: 'top top', end: () => `+=${0.85 * Math.min(window.innerHeight, section.offsetHeight - window.innerHeight)}`, scrub: true }
    : { trigger: photo, start: 'clamp(top 80%)', end: 'top top', scrub: true };
  gsap.fromTo(photo, { '--expand': 0 }, { '--expand': 1, ease: 'power1.inOut', scrollTrigger });
}

/** data-reveal="lines": el título sube por líneas y luego recupera su HTML original */
function revealLines(title: HTMLElement) {
  SplitText.create(title, {
    type: 'lines',
    mask: 'lines',
    linesClass: 'reveal-line',
    autoSplit: true,
    onSplit: (split) =>
      gsap.from(split.lines, {
        yPercent: 130,
        duration: 1.1,
        ease: 'power4.out',
        stagger: 0.09,
        scrollTrigger: { trigger: title, start: 'clamp(top 86%)', once: true },
        onComplete: () => split.revert(),
      }),
  });
}

/** data-reveal="rise": aparece con un desplazamiento corto; lo que entra junto se escalona */
function revealRise(elements: HTMLElement[], context: gsap.Context) {
  if (elements.length === 0) return;
  gsap.set(elements, { opacity: 0, y: 40 });
  ScrollTrigger.batch(elements, {
    start: 'clamp(top 90%)',
    once: true,
    onEnter: (batch) => context.add(() => gsap.to(batch, { opacity: 1, y: 0, duration: 0.9, ease: 'power3.out', stagger: 0.08, clearProps: 'opacity,transform' })),
  });
}

/** data-enter: entra desde un costado, o flota y se acerca. En la primera pantalla la entrada es solo CSS y aquí se acerca al bajar. */
function enter(element: HTMLElement, below: boolean) {
  const parent = element.parentElement ?? element;
  const float = element.dataset.enter === 'float';
  if (below) {
    // Queda sin la entrada de CSS para siempre: devolvérsela la repetiría al girar la pantalla
    element.style.animation = 'none';
    const from = float ? { x: 0, y: () => window.innerHeight * 0.16, scale: 0.8 } : { x: () => window.innerWidth * 0.7, y: 0, scale: 1 };
    gsap.fromTo(element, from, { x: 0, y: 0, scale: 1, ease: 'power2.out', scrollTrigger: { trigger: parent, start: 'clamp(top bottom)', end: 'top 15%', scrub: true, invalidateOnRefresh: true } });
  } else if (float) {
    const section = element.closest<HTMLElement>('[data-pin][data-active]');
    gsap.fromTo(element, { x: 0, y: 0, scale: 1 }, { x: 0, y: 0, scale: 1.14, ease: 'none', scrollTrigger: { trigger: section ?? parent, start: 'clamp(top top)', end: section ? 'bottom bottom' : 'bottom top', scrub: true } });
  }
}

/** data-count: anima una copia oculta a los lectores de pantalla; el valor real sigue en el HTML */
function count(element: HTMLElement, below: boolean): () => void {
  const value = Number(element.dataset.count);
  const text = element.textContent ?? '';
  if (!Number.isFinite(value) || element.childElementCount > 0) return () => {};
  const width = element.getBoundingClientRect().width;
  const real = document.createElement('span');
  const shown = document.createElement('span');
  real.className = 'sr-only';
  shown.ariaHidden = 'true';
  shown.className = 'count-shown';
  shown.style.minWidth = `${width}px`;
  shown.textContent = text;
  real.append(...element.childNodes);
  element.append(real, shown);
  const restore = () => {
    if (real.parentNode === element) element.replaceChildren(...real.childNodes);
  };
  // Lo que ya se ve no vuelve a cero: solo termina de subir
  const state = { value: below ? 0 : value * 0.6 };
  gsap.to(state, {
    value,
    duration: 1.6,
    ease: 'power3.out',
    onUpdate: () => { shown.textContent = countText(text, state.value); },
    onComplete: restore,
    scrollTrigger: below ? { trigger: element, start: 'clamp(top 88%)', once: true } : undefined,
  });
  return restore;
}

/** Cambia la altura de la página sin mover lo que la persona está viendo */
function keepPlace(main: HTMLElement, change: () => void) {
  const sections = [main, ...main.querySelectorAll<HTMLElement>(':scope > *, section, [data-pin], [data-sideways]')];
  const anchor = sections.filter((section) => top(section) <= 1).at(-1);
  const before = anchor ? top(anchor) : 0;
  change();
  const moved = anchor ? top(anchor) - before : 0;
  if (Math.abs(moved) > 1) window.scrollBy({ top: moved, behavior: 'instant' });
}

/**
 * Pone en marcha el movimiento de la página actual y devuelve cómo deshacerlo.
 * `place` es la posición a la que se vuelve (atrás o recarga); sin ella se conserva lo que la persona está viendo.
 * `leaving`: la página se va, no hace falta cuidar el lugar.
 */
export function startMotion(site: HTMLElement, place: number | null): (leaving?: boolean) => void {
  const main = site.querySelector('main') ?? site;
  const all = (selector: string) => Array.from(main.querySelectorAll<HTMLElement>(selector));
  const isBelow = (element: HTMLElement) => top(element) >= window.innerHeight;
  const below = new Set(all('[data-reveal], [data-enter], [data-count]').filter(isBelow));
  const stills: Still[] = [];
  const cleanups: Array<() => void> = [];
  let alive = true;
  const context = gsap.context(() => {});

  const lenis = new Lenis({ lerp: 0.12, anchors: true, allowNestedScroll: true });
  const raf = (time: number) => lenis.raf(time * 1000);

  const stop = (leaving = false) => {
    alive = false;
    const undo = () => {
      cleanups.forEach((cleanup) => cleanup());
      context.revert();
      delete site.dataset.motion;
    };
    if (leaving) undo();
    else keepPlace(main, undo);
    gsap.ticker.remove(raf);
    lenis.destroy();
  };

  try {
    keepPlace(main, () => {
      site.dataset.motion = 'on';
      context.add(() => {
        for (const section of all('[data-pin], [data-sideways]')) {
          const track = section.querySelector<HTMLElement>('[data-track]');
          const row = section.hasAttribute('data-sideways');
          if (row && !track) continue;
          const stage = hold(section, Number(row ? section.dataset.sideways : section.dataset.pin));
          if (!stage) continue;
          cleanups.push(() => release(section));
          if (!row) cleanups.push(() => section.querySelectorAll('[data-current]').forEach((step) => step.removeAttribute('data-current')));
          stills.push(row ? sideways(section, stage, track!) : pin(section, stage));
        }
        all('[data-expand]').forEach(expand);
        for (const element of all('[data-enter]')) {
          if (below.has(element)) enter(element, true);
          // GSAP leería a medias la entrada de CSS: se espera a que termine
          else void Promise.allSettled(element.getAnimations().map((animation) => animation.finished)).then(() => {
            if (alive) context.add(() => enter(element, false));
          });
        }
        all('[data-count]').forEach((element) => {
          if (below.has(element) || isInView(element)) cleanups.push(count(element, below.has(element)));
        });
        const reveals = all('[data-reveal]').filter((element) => below.has(element));
        // Solo un texto simple se puede partir en líneas sin tocar elementos de React
        const splits = (element: HTMLElement) => element.dataset.reveal === 'lines' && element.childElementCount === 0;
        reveals.filter(splits).forEach(revealLines);
        revealRise(reveals.filter((element) => !splits(element)), context);
      });
    });

    if (place !== null) {
      const restore = () => { if (alive) window.scrollTo({ top: place, behavior: 'instant' }); };
      restore();
      // Con un # en la dirección, el navegador salta después a esa sección
      requestAnimationFrame(restore);
    }

    // Lenis y ScrollTrigger avanzan en el mismo cuadro
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    // Fuentes, fotos y acordeones cambian las medidas
    const refresh = gsap.delayedCall(0.2, () => ScrollTrigger.refresh(true)).pause();
    const remeasure = () => { refresh.restart(true); };
    void document.fonts.ready.then(() => { if (alive) remeasure(); });
    main.addEventListener('load', remeasure, true);
    const sizes = new ResizeObserver(remeasure);
    [main, ...all('[data-track]')].forEach((element) => sizes.observe(element));

    // Con un diálogo o el menú del celular abiertos, la página de atrás no se mueve
    const watch = () => {
      if (site.querySelector('dialog[open], [aria-modal="true"], #menu-movil')) lenis.stop();
      else lenis.start();
    };
    const dialogs = new MutationObserver(watch);
    dialogs.observe(site, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'aria-modal'] });
    watch();

    // Con el teclado manda el navegador: se corta la inercia y, si el foco cae en algo que no está a la vista, se va hasta allí
    const onKey = () => lenis.reset();
    const onFocus = (event: FocusEvent) => {
      for (const still of stills) {
        const position = still.focus(event.target as HTMLElement);
        if (position === null) continue;
        lenis.reset();
        lenis.scrollTo(position, { immediate: true, force: true });
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    main.addEventListener('focusin', onFocus);

    cleanups.push(() => {
      refresh.kill();
      sizes.disconnect();
      dialogs.disconnect();
      main.removeEventListener('load', remeasure, true);
      window.removeEventListener('keydown', onKey);
      main.removeEventListener('focusin', onFocus);
    });
    ScrollTrigger.refresh();
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

function isInView(element: HTMLElement) {
  const { top: start, bottom } = element.getBoundingClientRect();
  return bottom > 0 && start < window.innerHeight;
}
