import { useRevealOnScroll } from '../utils/useReveal';

interface SobreViewProps {
  onVoltar: () => void;
}

// Tela própria "Conheça a Viver Melhor" (antes era uma seção no meio da
// página inicial). Os textos são os mesmos de antes; só mudaram o lugar
// e a apresentação.
export function SobreView({ onVoltar }: SobreViewProps) {
  const raizRef = useRevealOnScroll<HTMLElement>();

  return (
    <section className="lp2 lp2-pagina" ref={raizRef}>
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
        <h4>Como funciona</h4>
        <ol>
          <li><strong>Avaliação:</strong> a fisioterapeuta conhece seu caso e suas queixas.</li>
          <li><strong>Plano de tratamento:</strong> vocês combinam objetivos e frequência das sessões.</li>
          <li><strong>Sessões:</strong> tratamento acompanhado de perto, ajustando conforme sua evolução.</li>
          <li><strong>Lembrete no WhatsApp:</strong> você recebe aviso da sessão e confirma pelo celular.</li>
        </ol>
        <h4>Áreas atendidas</h4>
        <p>
          Reabilitação ortopédica e neurológica, fisioterapia geriátrica,
          cardiorrespiratória, pélvica, esportiva, Pilates clínico e
          atendimento domiciliar. A área de cada profissional aparece no
          cartão dela, na página inicial.
        </p>
        <h4>Perguntas frequentes</h4>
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
