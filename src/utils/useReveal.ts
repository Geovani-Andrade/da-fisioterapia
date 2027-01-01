import { useEffect, useRef } from 'react';

// Animação suave ao rolar: elementos com a classe "lp2-reveal" dentro do
// contêiner ganham a classe "visivel" quando entram na tela (fade + leve
// subida, definido no CSS). Usa IntersectionObserver, sem biblioteca.
// Quem prefere menos movimento (prefers-reduced-motion) recebe tudo
// visível de imediato — o CSS também garante isso.
export function useRevealOnScroll<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const raiz = ref.current;
    if (!raiz) return;
    const alvos = raiz.querySelectorAll<HTMLElement>('.lp2-reveal');
    if (alvos.length === 0) return;

    const semMovimento =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (semMovimento || !('IntersectionObserver' in window)) {
      alvos.forEach((alvo) => alvo.classList.add('visivel'));
      return;
    }

    const observador = new IntersectionObserver(
      (entradas) => {
        entradas.forEach((entrada) => {
          if (entrada.isIntersecting) {
            entrada.target.classList.add('visivel');
            observador.unobserve(entrada.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -24px 0px' },
    );
    alvos.forEach((alvo) => observador.observe(alvo));
    return () => observador.disconnect();
  });

  return ref;
}
