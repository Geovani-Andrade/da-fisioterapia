import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AgendaView } from './components/AgendaView';
import { ComunidadeCursosView } from './components/ComunidadeCursosView';
import { LoginView } from './components/LoginView';
import { NotasFiscaisView } from './components/NotasFiscaisView';
import { PacientesView } from './components/PacientesView';
import { SimuladorTributarioView } from './components/SimuladorTributarioView';
import { WhatsAppView } from './components/WhatsAppView';
import { supabase } from './services/supabase';

type AbaAtiva =
  | 'cadastro'
  | 'financeiro'
  | 'agenda'
  | 'tributario'
  | 'comunidade'
  | 'whatsapp'
  | 'notas_fiscais'
  | 'login';

type TipoPerfilUsuario = 'paciente' | 'fisioterapeuta';

interface ContatoFisioterapeuta {
  nome: string;
  whatsapp: string | null;
}

const ABAS_FISIOTERAPEUTA: AbaAtiva[] = [
  'cadastro',
  'financeiro',
  'agenda',
  'tributario',
  'whatsapp',
  'notas_fiscais',
];

const ABAS_PACIENTE: AbaAtiva[] = ['agenda', 'comunidade'];

const BREAKPOINT_MOBILE = 820;

function verificarTelaMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= BREAKPOINT_MOBILE;
}

function limparTelefoneWhatsApp(telefone: string): string {
  const digitos = telefone.replace(/\D/g, '');
  if (!digitos) return '';
  return digitos.startsWith('55') ? digitos : `55${digitos}`;
}

function obterPrimeiroNome(
  nomePerfil?: string | null,
  nomeMeta?: string | null,
  email?: string | null,
): string {
  const candidatoNome = (nomePerfil || nomeMeta || '').trim();
  if (candidatoNome) {
    const primeiraPalavra = candidatoNome.split(/\s+/)[0];
    if (primeiraPalavra) {
      return (
        primeiraPalavra.charAt(0).toUpperCase() +
        primeiraPalavra.slice(1).toLowerCase()
      );
    }
  }

  if (email) {
    const localPart = email.split('@')[0] || '';
    const token = localPart.split(/[._-]/)[0]?.replace(/\d+/g, '') || '';
    if (token) {
      return token.charAt(0).toUpperCase() + token.slice(1).toLowerCase();
    }
  }

  return 'Usuário';
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [tipoPerfil, setTipoPerfil] = useState<TipoPerfilUsuario>('paciente');
  const [nomePerfil, setNomePerfil] = useState<string>('');
  const [contatoFisio, setContatoFisio] =
    useState<ContatoFisioterapeuta | null>(null);
  const [carregandoSessao, setCarregandoSessao] = useState(true);
  const [isMobile, setIsMobile] = useState<boolean>(() => verificarTelaMobile());
  const [exibindoMenuMobile, setExibindoMenuMobile] = useState<boolean>(() =>
    verificarTelaMobile(),
  );
  const [abaAtiva, setAbaAtiva] = useState<AbaAtiva>('comunidade');

  useEffect(() => {
    function handleResize() {
      const mobileAtual = verificarTelaMobile();
      setIsMobile((anterior) => {
        if (mobileAtual && !anterior) {
          setExibindoMenuMobile(true);
        }
        if (!mobileAtual && anterior) {
          setExibindoMenuMobile(false);
        }
        return mobileAtual;
      });
    }

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  async function carregarPerfilUsuario(sessaoAtual: Session | null) {
    if (!sessaoAtual) {
      setTipoPerfil('paciente');
      setNomePerfil('');
      setContatoFisio(null);
      return 'paciente' as TipoPerfilUsuario;
    }

    const metaTipo = sessaoAtual.user.user_metadata?.tipo_perfil;
    const metaNome = sessaoAtual.user.user_metadata?.nome_completo;

    const { data } = await supabase
      .from('perfis')
      .select('tipo_perfil, nome_completo')
      .eq('id', sessaoAtual.user.id)
      .maybeSingle();

    const perfilResolvido: TipoPerfilUsuario =
      data?.tipo_perfil === 'fisioterapeuta' || metaTipo === 'fisioterapeuta'
        ? 'fisioterapeuta'
        : 'paciente';

    const nomeResolvido = data?.nome_completo || metaNome || '';

    setTipoPerfil(perfilResolvido);
    setNomePerfil(nomeResolvido);

    if (perfilResolvido === 'paciente') {
      const metaFisioId = sessaoAtual.user.user_metadata?.fisioterapeuta_id;
      const metaFisioNome = sessaoAtual.user.user_metadata?.fisioterapeuta_nome;
      const metaFisioWhats =
        sessaoAtual.user.user_metadata?.fisioterapeuta_whatsapp;

      const { data: pacienteVinculo } = await supabase
        .from('pacientes')
        .select('fisioterapeuta_id, fisioterapeuta_nome, fisioterapeuta_whatsapp')
        .ilike('nome_completo', nomeResolvido || sessaoAtual.user.email || '')
        .maybeSingle();

      const fisioIdResolvido =
        pacienteVinculo?.fisioterapeuta_id || metaFisioId || null;
      let nomeFisio =
        pacienteVinculo?.fisioterapeuta_nome || metaFisioNome || null;
      let whatsFisio =
        pacienteVinculo?.fisioterapeuta_whatsapp || metaFisioWhats || null;

      if (fisioIdResolvido) {
        const { data: perfilFisio } = await supabase
          .from('perfis')
          .select('nome_completo, telefone')
          .eq('id', fisioIdResolvido)
          .maybeSingle();

        if (perfilFisio?.nome_completo) {
          nomeFisio = perfilFisio.nome_completo;
        }
        if (perfilFisio?.telefone) {
          whatsFisio = perfilFisio.telefone;
        }
      }

      if (nomeFisio || whatsFisio) {
        setContatoFisio({
          nome: nomeFisio || 'Fisioterapeuta responsável',
          whatsapp: whatsFisio || null,
        });
      } else {
        setContatoFisio(null);
      }
    } else {
      setContatoFisio(null);
    }

    return perfilResolvido;
  }

  useEffect(() => {
    let ativo = true;

    async function carregarSessaoInicial() {
      const { data } = await supabase.auth.getSession();
      if (!ativo) return;

      const sessaoAtual = data.session ?? null;
      setSession(sessaoAtual);

      if (sessaoAtual) {
        const perfil = await carregarPerfilUsuario(sessaoAtual);
        if (!ativo) return;
        if (verificarTelaMobile()) {
          setExibindoMenuMobile(true);
        }
        setAbaAtiva(perfil === 'fisioterapeuta' ? 'cadastro' : 'agenda');
      } else {
        setAbaAtiva('comunidade');
      }

      setCarregandoSessao(false);
    }

    void carregarSessaoInicial();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, novaSessao) => {
      if (!ativo) return;
      setSession(novaSessao);

      if (novaSessao) {
        void carregarPerfilUsuario(novaSessao).then((perfil) => {
          if (!ativo) return;
          setAbaAtiva((atual) => {
            if (atual === 'login') {
              return perfil === 'fisioterapeuta' ? 'cadastro' : 'agenda';
            }
            if (perfil === 'paciente' && !ABAS_PACIENTE.includes(atual)) {
              return 'agenda';
            }
            return atual;
          });
          if (verificarTelaMobile()) {
            setExibindoMenuMobile(true);
          }
        });
      } else {
        setTipoPerfil('paciente');
        setNomePerfil('');
        setContatoFisio(null);
        setAbaAtiva((atual) =>
          ABAS_FISIOTERAPEUTA.includes(atual) ? 'login' : atual,
        );
      }
    });

    return () => {
      ativo = false;
      subscription.unsubscribe();
    };
  }, []);

  const estaLogado = Boolean(session);
  const ehFisioterapeuta = estaLogado && tipoPerfil === 'fisioterapeuta';
  const ehPaciente = estaLogado && tipoPerfil === 'paciente';

  function podeAcessarAba(destino: AbaAtiva): boolean {
    if (destino === 'comunidade') return true;
    if (destino === 'login') return !estaLogado;
    if (!estaLogado) return false;
    if (ehFisioterapeuta) return true;
    return ABAS_PACIENTE.includes(destino);
  }

  function selecionarAba(destino: AbaAtiva) {
    if (!session && ABAS_FISIOTERAPEUTA.includes(destino)) {
      setAbaAtiva('login');
      if (isMobile) {
        setExibindoMenuMobile(false);
      }
      return;
    }

    if (!podeAcessarAba(destino)) {
      setAbaAtiva(ehPaciente ? 'agenda' : 'comunidade');
      if (isMobile) {
        setExibindoMenuMobile(false);
      }
      return;
    }

    setAbaAtiva(destino);
    if (isMobile) {
      setExibindoMenuMobile(false);
    }
  }

  function abrirTelaLoginMobile() {
    setAbaAtiva('login');
    if (isMobile) {
      setExibindoMenuMobile(false);
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    setAbaAtiva('comunidade');
    if (isMobile) {
      setExibindoMenuMobile(true);
    }
  }

  const mostrarMenu = !isMobile || exibindoMenuMobile;
  const mostrarConteudo = !isMobile || !exibindoMenuMobile;
  const numeroFisioLimpo = contatoFisio?.whatsapp
    ? limparTelefoneWhatsApp(contatoFisio.whatsapp)
    : '';
  const primeiroNome = obterPrimeiroNome(
    nomePerfil,
    session?.user.user_metadata?.nome_completo,
    session?.user.email,
  );

  return (
    <div className="app-shell">
      {mostrarMenu && (
        <aside className="sidebar">
          <div className="sidebar-header">
            <div className="brand-row">
              <div className="brand-logo" aria-hidden="true">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M11 2a2 2 0 0 0-2 2v5H4a2 2 0 0 0-2 2v2c0 1.1.9 2 2 2h5v5c0 1.1.9 2 2 2h2a2 2 0 0 0 2-2v-5h5a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2h-5V4a2 2 0 0 0-2-2h-2z" />
                </svg>
              </div>
              <div>
                <h1>DA Fisioterapia</h1>
                <p className="sidebar-subtitle">
                  {ehFisioterapeuta
                    ? 'Área do Fisioterapeuta'
                    : ehPaciente
                      ? 'Área do Paciente'
                      : 'Gestão Clínica & Ecossistema'}
                </p>
              </div>
            </div>
            {estaLogado && (
              <div className="welcome-badge">
                <span>Olá, {primeiroNome}! 👋</span>
              </div>
            )}
          </div>

          {ehFisioterapeuta && (
            <div className="daily-summary-card">
              <span className="summary-icon" aria-hidden="true">
                📅
              </span>
              <div>
                <strong>Resumo do Dia:</strong>
                <p>Gestão de consultas &amp; fluxo ativo</p>
              </div>
            </div>
          )}

          {ehPaciente && (
            <div className="card" style={{ marginBottom: 0 }}>
              <strong style={{ display: 'block', fontSize: '0.92rem' }}>
                Sua Fisioterapeuta
              </strong>
              {contatoFisio ? (
                <div style={{ marginTop: '6px', fontSize: '0.86rem' }}>
                  <div>{contatoFisio.nome}</div>
                  {contatoFisio.whatsapp ? (
                    <div style={{ marginTop: '8px' }}>
                      <a
                        href={`https://wa.me/${numeroFisioLimpo}`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-success"
                        style={{
                          display: 'inline-block',
                          textDecoration: 'none',
                        }}
                      >
                        WhatsApp ({contatoFisio.whatsapp})
                      </a>
                    </div>
                  ) : (
                    <div style={{ color: 'var(--muted)', marginTop: '4px' }}>
                      WhatsApp não informado no perfil.
                    </div>
                  )}
                </div>
              ) : (
                <p
                  style={{
                    margin: '6px 0 0',
                    fontSize: '0.84rem',
                    color: 'var(--muted)',
                  }}
                >
                  Nenhuma fisioterapeuta vinculada ao seu cadastro ainda.
                </p>
              )}
            </div>
          )}

          <nav className="tabs-nav" aria-label="Navegação principal">
            {(!estaLogado || ehFisioterapeuta) && (
              <>
                <button
                  type="button"
                  className={`tab-btn menu-card ${abaAtiva === 'cadastro' ? 'active' : ''}`}
                  onClick={() => selecionarAba('cadastro')}
                  disabled={!isMobile && abaAtiva === 'cadastro'}
                >
                  <span className="menu-card-icon">👥</span>
                  <span className="menu-card-title">Cadastro</span>
                  <span className="menu-card-desc">
                    Pacientes, Prontuários &amp; Equipe
                  </span>
                </button>

                <button
                  type="button"
                  className={`tab-btn menu-card ${abaAtiva === 'agenda' ? 'active' : ''}`}
                  onClick={() => selecionarAba('agenda')}
                  disabled={!isMobile && abaAtiva === 'agenda'}
                >
                  <span className="menu-card-icon">🗓️</span>
                  <span className="menu-card-title">Agenda / Calendário</span>
                  <span className="menu-card-desc">
                    Consultas, Horários &amp; Plantões
                  </span>
                </button>

                <button
                  type="button"
                  className={`tab-btn menu-card ${abaAtiva === 'financeiro' ? 'active' : ''}`}
                  onClick={() => selecionarAba('financeiro')}
                  disabled={!isMobile && abaAtiva === 'financeiro'}
                >
                  <span className="menu-card-icon">💲</span>
                  <span className="menu-card-title">Controle Financeiro</span>
                  <span className="menu-card-desc">
                    Fluxo de Caixa &amp; Resumos
                  </span>
                </button>

                <button
                  type="button"
                  className={`tab-btn menu-card ${abaAtiva === 'tributario' ? 'active' : ''}`}
                  onClick={() => selecionarAba('tributario')}
                  disabled={!isMobile && abaAtiva === 'tributario'}
                >
                  <span className="menu-card-icon">🧮</span>
                  <span className="menu-card-title">Simulador PF x PJ</span>
                  <span className="menu-card-desc">
                    Comparativo Tributário
                  </span>
                </button>
              </>
            )}

            {ehPaciente && (
              <button
                type="button"
                className={`tab-btn menu-card ${abaAtiva === 'agenda' ? 'active' : ''}`}
                onClick={() => selecionarAba('agenda')}
                disabled={!isMobile && abaAtiva === 'agenda'}
              >
                <span className="menu-card-icon">🗓️</span>
                <span className="menu-card-title">Minha Agenda</span>
                <span className="menu-card-desc">
                  Meus horários &amp; consultas
                </span>
              </button>
            )}

            <button
              type="button"
              className={`tab-btn menu-card ${abaAtiva === 'comunidade' ? 'active' : ''}`}
              onClick={() => selecionarAba('comunidade')}
              disabled={!isMobile && abaAtiva === 'comunidade'}
            >
              <span className="menu-card-icon">📢</span>
              <span className="menu-card-title">Newsletter &amp; Eventos</span>
              <span className="menu-card-desc">
                Cursos, Parcerias &amp; Avisos
              </span>
            </button>

            {(!estaLogado || ehFisioterapeuta) && (
              <>
                <button
                  type="button"
                  className={`tab-btn menu-card ${abaAtiva === 'notas_fiscais' ? 'active' : ''}`}
                  onClick={() => selecionarAba('notas_fiscais')}
                  disabled={!isMobile && abaAtiva === 'notas_fiscais'}
                >
                  <span className="menu-card-icon">🧾</span>
                  <span className="menu-card-title">Notas Fiscais</span>
                  <span className="menu-card-desc">
                    Emissão &amp; Gestão de NF-e
                  </span>
                </button>

                <button
                  type="button"
                  className={`tab-btn menu-card ${abaAtiva === 'whatsapp' ? 'active' : ''}`}
                  onClick={() => selecionarAba('whatsapp')}
                  disabled={!isMobile && abaAtiva === 'whatsapp'}
                >
                  <span className="menu-card-icon">💬</span>
                  <span className="menu-card-title">WhatsApp</span>
                  <span className="menu-card-desc">
                    Mensagens &amp; Comunicação
                  </span>
                </button>
              </>
            )}
          </nav>

          <div className="sidebar-auth-actions">
            {estaLogado ? (
              <button
                type="button"
                className="btn btn-logout"
                onClick={handleLogout}
              >
                ↪ Sair ({primeiroNome})
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={abrirTelaLoginMobile}
              >
                Entrar na Clínica
              </button>
            )}

            <p
              style={{
                margin: '12px 0 0',
                fontSize: '0.75rem',
                color: 'var(--muted)',
                textAlign: 'center',
              }}
            >
              Suporte técnico / Dev:{' '}
              <a
                href="mailto:geovani.95.ga@gmail.com"
                style={{ color: 'inherit' }}
              >
                geovani.95.ga@gmail.com
              </a>
            </p>
          </div>
        </aside>
      )}

      {mostrarConteudo && (
        <main className="main-content">
          {isMobile && (
            <div className="mobile-back-bar">
              <button
                type="button"
                className="btn"
                onClick={() => setExibindoMenuMobile(true)}
              >
                ← Voltar ao menu
              </button>
            </div>
          )}

          {carregandoSessao ? (
            <p>Verificando sessão...</p>
          ) : (
            <>
              {abaAtiva === 'login' && !estaLogado && (
                <LoginView
                  onAcessarPublico={() => {
                    setAbaAtiva('comunidade');
                    if (isMobile) {
                      setExibindoMenuMobile(false);
                    }
                  }}
                />
              )}
              {abaAtiva === 'cadastro' && ehFisioterapeuta && (
                <PacientesView modo="cadastro" />
              )}
              {abaAtiva === 'financeiro' && ehFisioterapeuta && (
                <PacientesView modo="financeiro" />
              )}
              {abaAtiva === 'agenda' && ehFisioterapeuta && <AgendaView />}
              {abaAtiva === 'agenda' && ehPaciente && (
                <AgendaView
                  somenteLeituraPaciente
                  nomePacienteLogado={nomePerfil || session?.user.email || ''}
                />
              )}
              {abaAtiva === 'tributario' && ehFisioterapeuta && (
                <SimuladorTributarioView />
              )}
              {abaAtiva === 'comunidade' && <ComunidadeCursosView />}
              {abaAtiva === 'whatsapp' && ehFisioterapeuta && <WhatsAppView />}
              {abaAtiva === 'notas_fiscais' && ehFisioterapeuta && (
                <NotasFiscaisView />
              )}
            </>
          )}
        </main>
      )}
    </div>
  );
}

export default App;