import { useState } from 'react';
import {
  entrarListaEspera,
  formatarWhatsAppBr,
  validarWhatsAppBr,
  type PreferenciaHorario,
} from '../services/clinicaService';
import { useRevealOnScroll } from '../utils/useReveal';
import { FundoColagem } from './FundoColagem';

interface ListaEsperaViewProps {
  onVoltar: () => void;
}

// Tela própria da lista de espera (antes era um formulário embutido no
// meio da página inicial, que empurrava o conteúdo para baixo). Mesmo
// formulário e mesma gravação na tabela lista_espera de antes.
export function ListaEsperaView({ onVoltar }: ListaEsperaViewProps) {
  const raizRef = useRevealOnScroll<HTMLElement>();
  const [esperaNome, setEsperaNome] = useState('');
  const [esperaWhats, setEsperaWhats] = useState('');
  const [esperaProcura, setEsperaProcura] = useState('');
  const [esperaHorario, setEsperaHorario] = useState<PreferenciaHorario>('qualquer');
  const [esperaCidade, setEsperaCidade] = useState('');
  const [esperaEnviando, setEsperaEnviando] = useState(false);
  const [esperaErro, setEsperaErro] = useState<string | null>(null);
  const [esperaOk, setEsperaOk] = useState(false);

  async function enviarListaEspera() {
    setEsperaErro(null);
    if (esperaNome.trim().length < 2) { setEsperaErro('Escreva seu nome.'); return; }
    if (!validarWhatsAppBr(esperaWhats)) {
      setEsperaErro('Confira o WhatsApp: celular com DDD, por exemplo (35) 9 9999-9999.');
      return;
    }
    try {
      setEsperaEnviando(true);
      await entrarListaEspera({
        nome: esperaNome,
        whatsapp: esperaWhats,
        procura: esperaProcura,
        preferenciaHorario: esperaHorario,
        cidadeBairro: esperaCidade,
      });
      setEsperaOk(true);
    } catch (err) {
      setEsperaErro(err instanceof Error ? err.message : 'Não foi possível enviar. Tente de novo.');
    } finally {
      setEsperaEnviando(false);
    }
  }

  return (
    <section className="lp2 lp2-pagina lp2-com-fundo" ref={raizRef}>
      <FundoColagem />
      <button type="button" className="lp2-voltar" onClick={onVoltar}>
        ← Voltar
      </button>

      <div className="lp2-reveal">
        <h2 className="lp2-pagina-titulo">Lista de espera</h2>
        <p className="lp2-sub">
          Sem cadastro e sem senha: deixe seu WhatsApp e chamamos você
          quando abrir um horário.
        </p>
      </div>

      <section className="lp2-espera lp2-reveal" aria-label="Lista de espera">
        {esperaOk ? (
          <>
            <p className="lp2-espera-ok" role="status">
              Recebido! Quando abrir um horário, chamamos você no WhatsApp.
            </p>
            <button type="button" className="lp2-btn lp2-btn-principal" onClick={onVoltar}>
              Voltar para a página inicial
            </button>
          </>
        ) : (
          <>
            <p>Preencha rapidinho. Não precisa criar conta.</p>
            <label>
              Seu nome
              <input value={esperaNome} onChange={(e) => setEsperaNome(e.target.value)} autoComplete="name" placeholder="Nome" />
            </label>
            <label>
              WhatsApp
              <input
                value={esperaWhats}
                onChange={(e) => {
                  const v = e.target.value;
                  const d = validarWhatsAppBr(v);
                  setEsperaWhats(d ? formatarWhatsAppBr(d) : v);
                }}
                inputMode="tel"
                autoComplete="tel"
                placeholder="(35) 9 9999-9999"
              />
            </label>
            <label>
              O que você procura? (opcional)
              <input value={esperaProcura} onChange={(e) => setEsperaProcura(e.target.value)} placeholder="Ex.: dor no joelho, pós-operatório, Pilates" />
            </label>
            <label>
              Melhor horário (opcional)
              <select value={esperaHorario} onChange={(e) => setEsperaHorario(e.target.value as PreferenciaHorario)}>
                <option value="qualquer">Qualquer horário</option>
                <option value="manha">Manhã</option>
                <option value="tarde">Tarde</option>
                <option value="noite">Noite</option>
              </select>
            </label>
            <label>
              Cidade / bairro (opcional)
              <input value={esperaCidade} onChange={(e) => setEsperaCidade(e.target.value)} placeholder="Ex.: Itajubá, Centro" />
            </label>
            {esperaErro && <p className="lp2-espera-erro" role="alert">{esperaErro}</p>}
            <button type="button" className="lp2-btn lp2-btn-principal" disabled={esperaEnviando} onClick={() => void enviarListaEspera()}>
              {esperaEnviando ? 'Enviando…' : 'Quero entrar na lista'}
            </button>
          </>
        )}
      </section>
    </section>
  );
}
