import { useRevealOnScroll } from '../utils/useReveal';
import { FundoColagem } from './FundoColagem';

interface SobreViewProps {
  onVoltar: () => void;
}

const AREAS_ATUACAO = [
  'Geriátrica (idosos)',
  'Ortopédica e traumatológica',
  'Neurológica adulto e pediátrica',
  'Cardiorrespiratória',
  'Saúde da mulher',
  'Pélvica',
  'Esportiva',
  'Pilates clínico',
  'Atendimento domiciliar',
];

// Tela própria "Conheça a Viver Melhor": conteúdo em três blocos —
// Nosso atendimento, Áreas de atuação e Dúvidas frequentes — em itens
// curtos, sobre o mesmo fundo em grade de quadros das telas públicas.
export function SobreView({ onVoltar }: SobreViewProps) {
  const raizRef = useRevealOnScroll<HTMLElement>();

  return (
    <section className="lp2 lp2-pagina lp2-com-fundo" ref={raizRef}>
      <FundoColagem />
      <button type="button" className="lp2-voltar" onClick={onVoltar}>
        ← Voltar
      </button>

      <div className="lp2-reveal">
        <h2 className="lp2-pagina-titulo">Conheça a Viver Melhor</h2>
        <p className="lp2-sub">
          Fisioterapia com cuidado e movimento, em Itajubá e região —
          atendimento na clínica e em domicílio.
        </p>
      </div>

      <section className="lp2-conheca lp2-reveal" aria-label="Conheça a Viver Melhor">
        <h4>Nosso atendimento</h4>
        <ul className="lp2-lista">
          <li>Avaliação completa na primeira sessão</li>
          <li>Plano de tratamento feito para o seu caso</li>
          <li>Sessões na clínica ou na sua casa, em Itajubá e região</li>
          <li>Lembrete e confirmação pelo WhatsApp, sem precisar ligar</li>
        </ul>
        <h4>Áreas de atuação</h4>
        <span className="lp2-areas">
          {AREAS_ATUACAO.map((area) => (
            <span key={area} className="lp2-area-chip">{area}</span>
          ))}
        </span>
        <p className="lp2-conheca-nota">
          A área de cada fisioterapeuta aparece no cartão dela, na página
          inicial.
        </p>
        <h4>Dúvidas frequentes</h4>
        <details>
          <summary>Vocês atendem convênio?</summary>
          <p>Trabalhamos com atendimento particular e com convênios selecionados. Chame no WhatsApp da clínica que confirmamos o seu caso.</p>
        </details>
        <details>
          <summary>Atendem em domicílio?</summary>
          <p>Sim, em Itajubá e região, conforme a agenda da fisioterapeuta.</p>
        </details>
        <details>
          <summary>Como agendo?</summary>
          <p>Toque em “Sou paciente” para criar sua conta, ou entre na lista de espera na página inicial — sem cadastro — que chamamos você no WhatsApp quando abrir horário.</p>
        </details>
        <details>
          <summary>Preciso de encaminhamento médico?</summary>
          <p>Não é obrigatório para a avaliação. Se você tiver exames ou encaminhamento, traga: ajuda no plano de tratamento.</p>
        </details>
      </section>
    </section>
  );
}
