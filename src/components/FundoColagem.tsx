// Fundo em GRADE DE QUADROS de fotos das telas PÚBLICAS do site
// (página inicial, Conheça, lista de espera e mural público).
// Quadros quadrados grandes lado a lado, sem vão e SEM véu por cima:
// as fotos aparecem em força total, no estilo vitrine da Oakberry
// (grade de 3 colunas cobrindo a área de ponta a ponta). Os cartões e
// textos continuam sólidos por cima dos quadros. As telas internas de
// trabalho (agenda, cadastros, área logada) NÃO usam este fundo.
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
    <div className="lp2-colagem-fundo" aria-hidden="true">
      {tiles.map((src, indice) => (
        <img key={indice} src={src} alt="" />
      ))}
    </div>
  );
}
