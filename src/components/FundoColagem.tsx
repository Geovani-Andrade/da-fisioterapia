// Fundo em GRADE DE QUADROS de fotos das telas PÚBLICAS do site
// (página inicial, Conheça, lista de espera e mural público).
// Quadros quadrados grandes lado a lado, sem vão, no estilo vitrine
// da Oakberry (grade de 3 colunas cobrindo a área de ponta a ponta).
// Sobre a grade vai um VÉU CLARO de ~40% (areia translúcido): as fotos
// continuam reconhecíveis, mas clarinhas e calmas, sem brigar com os
// cartões e textos sólidos que ficam por cima. O véu é uma camada
// separada (.lp2-colagem-veu), então as fotos dentro dos cartões e a
// foto do topo (hero) NÃO são clareadas. As telas internas de trabalho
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
  // A sequência de fotos se repete em ciclos para cobrir páginas de
  // qualquer altura; cada ciclo começa em uma foto diferente, para o
  // mosaico não desenhar um padrão óbvio. Os quadros que passarem do
  // fim da página são cortados pelo transbordo escondido do invólucro.
  const tiles: string[] = [];
  for (let ciclo = 0; ciclo < 10; ciclo += 1) {
    for (let indice = 0; indice < FOTOS_COLAGEM.length; indice += 1) {
      tiles.push(FOTOS_COLAGEM[(indice + ciclo) % FOTOS_COLAGEM.length]);
    }
  }
  return (
    <>
      <div className="lp2-colagem-fundo" aria-hidden="true">
        {tiles.map((src, indice) => (
          <img key={indice} src={src} alt="" />
        ))}
      </div>
      {/* Véu claro sobre a grade inteira (só sobre os quadros do
          fundo; o conteúdo da página fica fora e não é clareado). */}
      <div className="lp2-colagem-veu" aria-hidden="true" />
    </>
  );
}
