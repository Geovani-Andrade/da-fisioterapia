// Fundo em colagem de fotos das telas PÚBLICAS do site (página inicial,
// Conheça, lista de espera, mural público e perfil público da fisio).
// Mosaico de fotos lado a lado com um véu areia translúcido por cima:
// os cartões sólidos e os textos continuam legíveis, mas a página fica
// "vestida" de fotos, no estilo vitrine. As telas internas de trabalho
// (agenda, cadastros, área logada) NÃO usam este fundo.
const FOTOS_COLAGEM = [
  '/fotos/hero.jpg',
  '/fotos/conheca.webp',
  '/fotos/pilates.webp',
  '/fotos/apoio-sessao.webp',
  '/fotos/apoio-acolhedora.jpg',
  '/fotos/idosa-bola.jpg',
];

export function FundoColagem() {
  // A sequência se repete para cobrir páginas mais altas sem esticar
  // demais nenhuma foto.
  const tiles = [...FOTOS_COLAGEM, ...FOTOS_COLAGEM];
  return (
    <>
      <div className="lp2-colagem-fundo" aria-hidden="true">
        {tiles.map((src, indice) => (
          <img key={indice} src={src} alt="" loading="lazy" />
        ))}
      </div>
      <div className="lp2-colagem-veu" aria-hidden="true" />
    </>
  );
}
