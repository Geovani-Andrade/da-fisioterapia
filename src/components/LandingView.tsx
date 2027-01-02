import { useEffect, useState } from 'react';
import {
  listarFisioterapeutas,
  listarPerfisPublicos,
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
import { useRevealOnScroll } from '../utils/useReveal';
import { FundoColagem } from './FundoColagem';

interface LandingViewProps {
  estaLogado: boolean;
  onSouPaciente: (fisioterapeutaId?: string) => void;
  onSouFisioterapeuta: () => void;
  onEntrar: () => void;
  onMural: () => void;
  onListaEspera: () => void;
  onSobre: () => void;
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

function IconeEscudoCheck() {
  return (
    <svg className="lp2-confianca-icone" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l7 3v5c0 4.6-3 7.7-7 9-4-1.3-7-4.4-7-9V6l7-3z" />
      <path d="m9 11.5 2.2 2.2L15.5 9.4" />
    </svg>
  );
}

function IconeConversa() {
  return (
    <svg className="lp2-confianca-icone" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.3Z"/>
    </svg>
  );
}

function IconeCasa() {
  return (
    <svg className="lp2-confianca-icone" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 11 9-8 9 8" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M9.5 21v-6h5v6" />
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
  onListaEspera,
  onSobre,
  onVoltarSistema,
}: LandingViewProps) {
  const raizRef = useRevealOnScroll<HTMLElement>();
  const [fisios, setFisios] = useState<FisioterapeutaOpcao[]>([]);
  const [perfis, setPerfis] = useState<Record<string, PerfilPublicoFisio>>({});
  const [perfilAberto, setPerfilAberto] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  // Áreas de atuação no cartão de cada fisio: começam recolhidas
  // (só o selo principal ao lado do rótulo) e expandem ao tocar.
  // Estado só na sessão da página, sem gravar nada.
  const [areasAbertas, setAreasAbertas] = useState<Record<string, boolean>>({});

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
    <section className="lp2" ref={raizRef}>
      <div className="lp2-hero">
        <img
          className="lp2-hero-foto"
          src="/fotos/hero.jpg"
          alt=""
          fetchPriority="high"
        />
        <div className="lp2-hero-veil" aria-hidden="true" />
        <div className="lp2-hero-conteudo">
      <div
        className="lp2-logo-wrap lp2-reveal"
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
              <stop offset="0%" stopColor="#1e6b4f" />
              <stop offset="100%" stopColor="#3e9b74" />
            </linearGradient>
            <linearGradient id="lp2-folha-direita" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#1e6b4f" />
              <stop offset="100%" stopColor="#3e9b74" />
            </linearGradient>
          </defs>
          <path
            d="M43 121C27 67 61 18 119 9"
            fill="none"
            stroke="#3e9b74"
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
          <circle cx="128" cy="34" r="13" fill="#1e6b4f" />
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

      <h2 className="lp2-frase lp2-reveal">Encontre a fisioterapeuta certa para você</h2>
      <p className="lp2-sub lp2-reveal">
        Profissionais aprovadas pela plataforma, atendimento na clínica e em
        domicílio.
      </p>

      {!estaLogado && (
        <div className="lp2-entrar-topo lp2-reveal">
          <span>Já tenho conta</span>
          <button type="button" className="lp2-entrar-btn" onClick={onEntrar}>
            Entrar
          </button>
        </div>
      )}

      {estaLogado ? (
        <div className="lp2-acoes lp2-reveal">
          <button
            type="button"
            className="lp2-btn lp2-btn-principal"
            onClick={onVoltarSistema}
          >
            Voltar ao sistema
          </button>
        </div>
      ) : (
        <div className="lp2-acoes lp2-reveal">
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
            onClick={onListaEspera}
          >
            Entrar na lista de espera
          </button>
          <p className="lp2-espera-nota">
            Sem cadastro e sem senha: deixe seu WhatsApp e chamamos você
            quando abrir um horário.
          </p>
        </div>
      )}
        </div>
      </div>

      {/* Daqui para baixo, o fundo é a colagem de fotos com véu areia:
          os cartões continuam sólidos por cima dela. */}
      <div className="lp2-colagem">
      <FundoColagem />

      <h3 className="lp2-titulo-fisios lp2-reveal">Nossas fisioterapeutas</h3>
      {carregando ? (
        <p className="lp2-vazio">Carregando…</p>
      ) : fisios.length === 0 ? (
        <p className="lp2-vazio">
          Em breve, os perfis das nossas fisioterapeutas aqui.
        </p>
      ) : (
        <div className="lp2-fisios lp2-reveal">
          {fisios.map((fisio) => {
            const perfil = perfis[fisio.id];
            const areas = separarAreas(perfil?.especialidades);
            const aberto = perfilAberto === fisio.id;
            const areasAberto = areasAbertas[fisio.id] ?? false;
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
              {areas.length > 0 && (
                <div className="lp2-areas-faixa">
                  <button
                    type="button"
                    className="lp2-areas-toggle"
                    aria-expanded={areasAberto}
                    aria-label={areasAberto ? 'Recolher áreas de atuação' : 'Ver todas as áreas de atuação'}
                    onClick={() =>
                      setAreasAbertas((anterior) => ({
                        ...anterior,
                        [fisio.id]: !areasAberto,
                      }))
                    }
                  >
                    <span className="lp2-areas-rotulo">Áreas de atuação</span>
                    <span className="lp2-area-chip lp2-area-chip-principal">{areas[0]}</span>
                    {areas.length > 1 && (
                      <svg
                        className={areasAberto ? 'lp2-areas-seta aberta' : 'lp2-areas-seta'}
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        focusable="false"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    )}
                  </button>
                  {areasAberto && areas.length > 1 && (
                    <span className="lp2-areas">
                      {areas.slice(1).map((area) => (
                        <span key={area} className="lp2-area-chip">
                          {area}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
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

      <section className="lp2-confianca lp2-reveal" aria-label="Confiança e atendimento">
        <div className="lp2-confianca-itens">
          <span className="lp2-confianca-item">
            <IconeEscudoCheck /> CREFITO verificado
          </span>
          <span className="lp2-confianca-item">
            <IconeConversa /> Confirmação pelo WhatsApp
          </span>
          <span className="lp2-confianca-item">
            <IconeCasa /> Na clínica ou na sua casa
          </span>
        </div>
      </section>

      <div className="lp2-mural-acao">
        <button type="button" className="lp2-btn" onClick={onMural}>
          Ver o mural
        </button>
      </div>

      <section
        className="lp2-faixa-pilates lp2-reveal"
        aria-label="Cuidado em todas as fases da vida"
      >
        <img
          className="lp2-faixa-foto"
          src="/fotos/pilates.webp"
          alt=""
          loading="lazy"
        />
        <div className="lp2-faixa-veil" aria-hidden="true" />
        <p className="lp2-faixa-frase">
          Cuidado em todas as fases da vida
        </p>
      </section>

      <section className="lp2-destaque-sobre lp2-reveal" aria-label="Conheça a Viver Melhor">
        <img
          className="lp2-sobre-foto"
          src="/fotos/conheca.webp"
          alt=""
          loading="lazy"
        />
        <div className="lp2-sobre-cartao">
          <h3>Conheça a Viver Melhor</h3>
          <p>
            Como funciona o atendimento, as áreas atendidas e as respostas
            para as dúvidas mais comuns.
          </p>
          <button type="button" className="lp2-btn lp2-btn-dourado" onClick={onSobre}>
            Conhecer a Viver Melhor
          </button>
        </div>
      </section>

      <footer className="lp2-rodape lp2-reveal">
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
      </div>
    </section>
  );
}
