import { useLayoutEffect, useRef } from 'react';

// Animação suave ao rolar: elementos com a classe "lp2-reveal" dentro do
// contêiner ganham a classe "visivel" quando entram na tela (fade + leve
// subida, definido no CSS). Usa IntersectionObserver, sem biblioteca.
//
// FAIL-SAFE: o conteúdo nasce VISÍVEL. Quem esconde os elementos até a
// revelação é a classe "lp2-reveal-on", que este hook só coloca no
// contêiner depois de confirmar que o IntersectionObserver existe e
// vai rodar — e um temporizador de segurança revela tudo de qualquer
// jeito após alguns segundos. Se qualquer elo falhar (navegador antigo,
// observador que não dispara, rolagem rápida), nada fica invisível.
// Quem prefere menos movimento (prefers-reduced-motion) nem recebe a
// classe: fica tudo visível de imediato, sem animação.
export function useRevealOnScroll<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useLayoutEffect(() => {
    const raiz = ref.current;
    if (!raiz) return;
    const alvos = raiz.querySelectorAll<HTMLElement>('.lp2-reveal');
    if (alvos.length === 0) return;

    const semMovimento =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (semMovimento || !('IntersectionObserver' in window)) {
      return;
    }

    raiz.classList.add('lp2-reveal-on');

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

    // Segurança: mesmo se o observador falhar em algum elemento,
    // em poucos segundos tudo aparece — nenhum buraco na página.
    const seguranca = window.setTimeout(() => {
      alvos.forEach((alvo) => alvo.classList.add('visivel'));
    }, 3000);

    return () => {
      observador.disconnect();
      window.clearTimeout(seguranca);
    };
  });

  return ref;
}
