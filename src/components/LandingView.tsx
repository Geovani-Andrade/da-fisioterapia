import { useEffect, useState } from 'react';
import {
  entrarListaEspera,
  formatarWhatsAppBr,
  listarFisioterapeutas,
  listarPerfisPublicos,
  validarWhatsAppBr,
  type PreferenciaHorario,
  type FisioterapeutaOpcao,
  type PerfilPublicoFisio,
} from '../services/clinicaService';
import {
  EMAIL_CLINICA,
  INSTAGRAM_CLINICA,
  urlWhatsAppClinica,
  urlWhatsAppGeovani,
} from '../utils/contato';
import { separarAreas } from '../utils/areasAtuacao';

interface LandingViewProps {
  estaLogado: boolean;
  onSouPaciente: (fisioterapeutaId?: string) => void;
  onSouFisioterapeuta: () => void;
  onEntrar: () => void;
  onMural: () => void;
  onVoltarSistema: () => void;
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return 'F';
  const primeira = partes[0].charAt(0);
  const ultima = partes.length > 1 ? partes[partes.length - 1].charAt(0) : '';
  return (primeira + ultima).toUpperCase();
}

function formatarNome(nome: string): string {
  return nome
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((parte) =>
      ['de', 'da', 'do', 'das', 'dos', 'e'].includes(parte)
        ? parte
        : parte.charAt(0).toUpperCase() + parte.slice(1),
    )
    .join(' ');
}

// Página de entrada pública (só para quem chega deslogado; logado pode
// visitar pelo menu). Não muda o sistema de quem já usa: agenda, pacientes
// e o resto continuam exatamente como estavam.
function IconeWhatsApp() {
  return (
    <svg className="lp2-rodape-icone" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.3Z"/>
    </svg>
  );
}

function IconeInstagram() {
  return (
    <svg className="lp2-rodape-icone" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconeEmail() {
  return (
    <svg className="lp2-rodape-icone" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

export function LandingView({
  estaLogado,
  onSouPaciente,
  onSouFisioterapeuta,
  onEntrar,
  onMural,
  onVoltarSistema,
}: LandingViewProps) {
  const [fisios, setFisios] = useState<FisioterapeutaOpcao[]>([]);
  const [perfis, setPerfis] = useState<Record<string, PerfilPublicoFisio>>({});
  const [perfilAberto, setPerfilAberto] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [esperaAberta, setEsperaAberta] = useState(false);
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

  useEffect(() => {
    let ativo = true;
    Promise.all([listarFisioterapeutas(), listarPerfisPublicos()])
      .then(([lista, publicos]) => {
        if (!ativo) return;
        setFisios(lista);
        setPerfis(Object.fromEntries(publicos.map((pp) => [pp.fisio_id, pp])));
      })
      .catch(() => {
        if (ativo) setFisios([]);
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, []);

  return (
    <section className="lp2">
      <div
        className="lp2-logo-wrap"
        role="img"
        aria-label="Viver Melhor Fisioterapia"
      >
        <svg
          className="lp2-logo-simbolo"
          viewBox="0 -14 220 184"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <linearGradient id="lp2-folha-esquerda" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#0b6e8c" />
              <stop offset="100%" stopColor="#20b486" />
            </linearGradient>
            <linearGradient id="lp2-folha-direita" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#087f8c" />
              <stop offset="100%" stopColor="#15917b" />
            </linearGradient>
          </defs>
          <path
            d="M43 121C27 67 61 18 119 9"
            fill="none"
            stroke="#15917b"
            strokeLinecap="round"
            strokeWidth="7"
            opacity="0.32"
          />
          <path
            d="M106 149C57 135 35 86 48 27C83 48 103 89 106 149Z"
            fill="url(#lp2-folha-esquerda)"
          />
          <path
            d="M111 151C146 134 171 97 175 40C140 61 117 99 111 151Z"
            fill="url(#lp2-folha-direita)"
          />
          <path
            d="M99 137C82 108 68 76 57 42M120 140C137 111 154 79 167 51"
            fill="none"
            stroke="#ffffff"
            strokeLinecap="round"
            strokeWidth="3"
            opacity="0.38"
          />
          <circle cx="128" cy="34" r="13" fill="#0b4f6c" />
          <path
            d="M124 54C105 78 97 108 105 145"
            fill="none"
            stroke="#ffffff"
            strokeLinecap="round"
            strokeWidth="13"
          />
          <path
            d="M121 63C141 49 155 32 160 13M105 145C124 130 145 128 167 138"
            fill="none"
            stroke="#ffffff"
            strokeLinecap="round"
            strokeWidth="10"
          />
        </svg>
        <div className="lp2-logo-nome">Viver Melhor</div>
        <div className="lp2-logo-subtitulo">FISIOTERAPIA</div>
      </div>

      <h2 className="lp2-frase">Encontre a fisioterapeuta certa para você</h2>
      <p className="lp2-sub">
        Profissionais aprovadas pela plataforma, atendimento na clínica e em
        domicílio.
      </p>

      {estaLogado ? (
        <div className="lp2-acoes">
          <button
            type="button"
            className="lp2-btn lp2-btn-principal"
            onClick={onVoltarSistema}
          >
            Voltar ao sistema
          </button>
        </div>
      ) : (
        <div className="lp2-acoes">
          <button
            type="button"
            className="lp2-btn lp2-btn-principal"
            onClick={() => onSouPaciente()}
          >
            Sou paciente
          </button>
          <button
            type="button"
            className="lp2-btn"
            onClick={onSouFisioterapeuta}
          >
            Sou fisioterapeuta
          </button>
          <a
            className="lp2-btn"
            href={urlWhatsAppGeovani()}
            target="_blank"
            rel="noreferrer"
          >
            Sou empresa
          </a>
          <button
            type="button"
            className="lp2-btn lp2-btn-espera"
            onClick={() => setEsperaAberta((v) => !v)}
            aria-expanded={esperaAberta}
          >
            Entrar na lista de espera
          </button>
          <p className="lp2-espera-nota">
            Sem cadastro e sem senha: deixe seu WhatsApp e chamamos você
            quando abrir um horário.
          </p>
        </div>
      )}

      <h3 className="lp2-titulo-fisios">Nossas fisioterapeutas</h3>
      {carregando ? (
        <p className="lp2-vazio">Carregando…</p>
      ) : fisios.length === 0 ? (
        <p className="lp2-vazio">
          Em breve, os perfis das nossas fisioterapeutas aqui.
        </p>
      ) : (
        <div className="lp2-fisios">
          {fisios.map((fisio) => {
            const perfil = perfis[fisio.id];
            const areas = separarAreas(perfil?.especialidades);
            const aberto = perfilAberto === fisio.id;
            return (
            <article key={fisio.id} className="lp2-fisio-card">
              {perfil?.foto_url ? (
                <img className="lp2-avatar lp2-avatar-foto" src={perfil.foto_url} alt="" />
              ) : (
                <span className="lp2-avatar" aria-hidden="true">
                  {iniciais(fisio.nome)}
                </span>
              )}
              <div className="lp2-fisio-info">
                <strong>{formatarNome(fisio.nome)}</strong>
                <span>
                  {areas.length > 0
                    ? 'Fisioterapeuta'
                    : perfil?.chamada || 'Fisioterapeuta'}
                  {(perfil?.crefito || fisio.crefito) ? ` · CREFITO ${perfil?.crefito || fisio.crefito}` : ''}
                  {perfil?.cidade ? ` · ${perfil.cidade}` : ''}
                </span>
                {areas.length > 0 && (
                  <span className="lp2-areas">
                    {areas.map((area) => (
                      <span key={area} className="lp2-area-chip">{area}</span>
                    ))}
                  </span>
                )}
              </div>
              {perfil && (
                <button type="button" className="lp2-fisio-btn" onClick={() => setPerfilAberto(aberto ? null : fisio.id)}>
                  {aberto ? 'Fechar' : 'Ver perfil'}
                </button>
              )}
              {!estaLogado && (
                <button
                  type="button"
                  className="lp2-fisio-btn"
                  onClick={() => onSouPaciente(fisio.id)}
                >
                  Quero ser paciente
                </button>
              )}
              {perfil && aberto && (
                <div className="lp2-perfil-detalhe">
                  {perfil.bio && <p>{perfil.bio}</p>}
                  {perfil.anos_experiencia != null && <p><strong>Experiência:</strong> {perfil.anos_experiencia} anos</p>}
                  {perfil.formacao && <p><strong>Formação:</strong> {perfil.formacao}</p>}
                  {perfil.locais_trabalho && <p><strong>Onde já trabalhou:</strong> {perfil.locais_trabalho}</p>}
                  {perfil.telefone && (
                    <a className="lp2-fisio-btn" href={`https://wa.me/55${perfil.telefone.replace(/\D/g, '').replace(/^55/, '')}`} target="_blank" rel="noreferrer">
                      WhatsApp
                    </a>
                  )}
                </div>
              )}
            </article>
            );
          })}
        </div>
      )}

      {!estaLogado && (
        <p className="lp2-entrar">
          Já tenho conta ·{' '}
          <button type="button" className="lp2-link" onClick={onEntrar}>
            Entrar
          </button>
        </p>
      )}
      <p className="lp2-entrar">
        <button type="button" className="lp2-link" onClick={onMural}>
          Ver o mural
        </button>
      </p>


      {esperaAberta && !estaLogado && (
        <section className="lp2-espera" aria-label="Lista de espera">
          {esperaOk ? (
            <p className="lp2-espera-ok" role="status">
              Recebido! Quando abrir um horário, chamamos você no WhatsApp.
            </p>
          ) : (
            <>
              <h3>Lista de espera</h3>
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
                O que você procura?
                <input value={esperaProcura} onChange={(e) => setEsperaProcura(e.target.value)} placeholder="Ex.: dor no joelho, pós-operatório, Pilates" />
              </label>
              <label>
                Melhor horário
                <select value={esperaHorario} onChange={(e) => setEsperaHorario(e.target.value as PreferenciaHorario)}>
                  <option value="qualquer">Qualquer horário</option>
                  <option value="manha">Manhã</option>
                  <option value="tarde">Tarde</option>
                  <option value="noite">Noite</option>
                </select>
              </label>
              <label>
                Cidade / bairro (se quiser)
                <input value={esperaCidade} onChange={(e) => setEsperaCidade(e.target.value)} placeholder="Ex.: Itajubá, Centro" />
              </label>
              {esperaErro && <p className="lp2-espera-erro" role="alert">{esperaErro}</p>}
              <button type="button" className="lp2-btn lp2-btn-principal" disabled={esperaEnviando} onClick={() => void enviarListaEspera()}>
                {esperaEnviando ? 'Enviando…' : 'Quero entrar na lista'}
              </button>
            </>
          )}
        </section>
      )}

      <section className="lp2-conheca" aria-label="Conheça a Viver Melhor">
        <h3>Conheça a Viver Melhor</h3>
        <p>
          Fisioterapia com cuidado e movimento, em Itajubá e região —
          atendimento na clínica e em domicílio.
        </p>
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
          cartão dela, aqui em cima.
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
          <p>Toque em “Sou paciente” para criar sua conta, ou entre na lista de espera aqui em cima — sem cadastro — que chamamos você no WhatsApp quando abrir horário.</p>
        </details>
        <details>
          <summary>Preciso de encaminhamento médico?</summary>
          <p>Não é obrigatório para a avaliação. Se você tiver exames ou encaminhamento, traga: ajuda no plano de tratamento.</p>
        </details>
      </section>

      <footer className="lp2-rodape">
        <strong>Viver Melhor Fisioterapia</strong>
        <nav className="lp2-rodape-links" aria-label="Contato da clínica">
          <a href={urlWhatsAppClinica()} target="_blank" rel="noreferrer">
            <IconeWhatsApp /> WhatsApp (35) 98477-4932
          </a>
          <a
            href={`https://www.instagram.com/${INSTAGRAM_CLINICA}/`}
            target="_blank"
            rel="noreferrer"
          >
            <IconeInstagram /> @{INSTAGRAM_CLINICA}
          </a>
          <a href={`mailto:${EMAIL_CLINICA}`}><IconeEmail /> {EMAIL_CLINICA}</a>
        </nav>
      </footer>
    </section>
  );
}
