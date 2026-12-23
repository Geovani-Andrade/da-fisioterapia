import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AgendaView } from './components/AgendaView';
import { LoginView } from './components/LoginView';
import { MuralView } from './components/MuralView';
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
  | 'mural'
  | 'whatsapp'
  | 'notas_fiscais'
  | 'login';

type TipoPerfilUsuario = 'paciente' | 'fisioterapeuta' | 'dev';
type VisaoAtiva = 'paciente' | 'fisioterapeuta' | 'dev';

interface ContatoFisioterapeuta {
  nome: string;
  whatsapp: string | null;
}

interface PacienteBuscaRapida {
  id: string;
  nome_completo: string;
  telefone?: string | null;
}

const PHI = 1.618;
const EMAIL_DEV = 'geovani.95.ga@gmail.com';
const CHAVE_ABA_STORAGE = 'da_fisio_aba_ativa_v1';
const CHAVE_MENU_MOBILE_STORAGE = 'da_fisio_menu_mobile_v1';

const TITULOS_ABAS: Record<AbaAtiva, string> = {
  cadastro: 'Cadastro & Prontuários',
  financeiro: 'Controle Financeiro',
  agenda: 'Agenda / Calendário',
  tributario: 'Simulador PF x PJ',
  mural: 'Mural da Clínica',
  whatsapp: 'WhatsApp',
  notas_fiscais: 'Notas Fiscais',
  login: 'Entrar',
};

const TODAS_ABAS: AbaAtiva[] = [
  'cadastro',
  'financeiro',
  'agenda',
  'tributario',
  'mural',
  'whatsapp',
  'notas_fiscais',
  'login',
];

const ABAS_FISIOTERAPEUTA: AbaAtiva[] = [
  'cadastro',
  'financeiro',
  'agenda',
  'tributario',
  'whatsapp',
  'notas_fiscais',
];

const ABAS_PACIENTE: AbaAtiva[] = ['agenda', 'mural'];

const BREAKPOINT_MOBILE = 820;

function verificarTelaMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= BREAKPOINT_MOBILE;
}

function lerAbaSalva(): AbaAtiva | null {
  if (typeof window === 'undefined') return null;
  const salva = window.localStorage.getItem(CHAVE_ABA_STORAGE);
  if (salva && TODAS_ABAS.includes(salva as AbaAtiva)) {
    return salva as AbaAtiva;
  }
  return null;
}

function salvarAba(aba: AbaAtiva): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(CHAVE_ABA_STORAGE, aba);
}

function lerMenuMobileSalvo(): boolean | null {
  if (typeof window === 'undefined') return null;
  const salvo = window.localStorage.getItem(CHAVE_MENU_MOBILE_STORAGE);
  if (salvo === 'true') return true;
  if (salvo === 'false') return false;
  return null;
}

function salvarMenuMobile(aberto: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(CHAVE_MENU_MOBILE_STORAGE, String(aberto));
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
  const [visaoSimulada, setVisaoSimulada] = useState<VisaoAtiva>('dev');
  const [nomePerfil, setNomePerfil] = useState<string>('');
  const [contatoFisio, setContatoFisio] =
    useState<ContatoFisioterapeuta | null>(null);
  const [carregandoSessao, setCarregandoSessao] = useState(true);
  const [isMobile, setIsMobile] = useState<boolean>(() => verificarTelaMobile());
  const [exibindoMenuMobile, setExibindoMenuMobile] = useState<boolean>(() => {
    if (!verificarTelaMobile()) return false;
    const salvo = lerMenuMobileSalvo();
    return salvo !== null ? salvo : true;
  });
  const [abaAtiva, setAbaAtiva] = useState<AbaAtiva>(
    () => lerAbaSalva() ?? 'mural',
  );

  // UX: Busca rápida (Ctrl/Cmd + K) e toast discreto
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [termoBusca, setTermoBusca] = useState('');
  const [pacientesBusca, setPacientesBusca] = useState<PacienteBuscaRapida[]>(
    [],
  );
  const [carregandoBusca, setCarregandoBusca] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  function mostrarToast(msg: string) {
    setToastMsg(msg);
  }

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  function atualizarAba(novaAba: AbaAtiva) {
    setAbaAtiva(novaAba);
    salvarAba(novaAba);
  }

  function atualizarMenuMobile(aberto: boolean) {
    setExibindoMenuMobile(aberto);
    salvarMenuMobile(aberto);
  }

  useEffect(() => {
    function handleResize() {
      const mobileAtual = verificarTelaMobile();
      setIsMobile((anterior) => {
        if (mobileAtual && !anterior) {
          const salvo = lerMenuMobileSalvo();
          const estadoMenu = salvo !== null ? salvo : true;
          setExibindoMenuMobile(estadoMenu);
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
      setVisaoSimulada('dev');
      setNomePerfil('');
      setContatoFisio(null);
      return 'paciente' as TipoPerfilUsuario;
    }

    const emailAtual = (sessaoAtual.user.email || '').trim().toLowerCase();
    const metaTipo = sessaoAtual.user.user_metadata?.tipo_perfil;
    const metaNome = sessaoAtual.user.user_metadata?.nome_completo;

    const { data } = await supabase
      .from('perfis')
      .select('tipo_perfil, nome_completo')
      .eq('id', sessaoAtual.user.id)
      .maybeSingle();

    const tipoBancoOuMeta = data?.tipo_perfil || metaTipo;
    const perfilResolvido: TipoPerfilUsuario =
      emailAtual === EMAIL_DEV || tipoBancoOuMeta === 'dev'
        ? 'dev'
        : tipoBancoOuMeta === 'fisioterapeuta'
          ? 'fisioterapeuta'
          : 'paciente';

    const nomeResolvido = data?.nome_completo || metaNome || '';

    setTipoPerfil(perfilResolvido);
    setVisaoSimulada(perfilResolvido === 'dev' ? 'dev' : perfilResolvido);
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
      const abaSalva = lerAbaSalva();

      if (sessaoAtual) {
        const perfil = await carregarPerfilUsuario(sessaoAtual);
        if (!ativo) return;

        const padraoLogado: AbaAtiva =
          perfil === 'fisioterapeuta' || perfil === 'dev'
            ? 'cadastro'
            : 'agenda';

        if (abaSalva && abaSalva !== 'login') {
          if (perfil === 'paciente' && !ABAS_PACIENTE.includes(abaSalva)) {
            atualizarAba('agenda');
          } else {
            atualizarAba(abaSalva);
          }
        } else {
          atualizarAba(padraoLogado);
        }
      } else {
        atualizarAba(abaSalva && abaSalva !== 'login' ? abaSalva : 'mural');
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
            let proxima: AbaAtiva = atual;
            if (atual === 'login') {
              proxima =
                perfil === 'fisioterapeuta' || perfil === 'dev'
                  ? 'cadastro'
                  : 'agenda';
            } else if (
              perfil === 'paciente' &&
              !ABAS_PACIENTE.includes(atual)
            ) {
              proxima = 'agenda';
            }
            salvarAba(proxima);
            return proxima;
          });
        });
      } else {
        setTipoPerfil('paciente');
        setVisaoSimulada('dev');
        setNomePerfil('');
        setContatoFisio(null);
        setAbaAtiva((atual) => {
          const proxima: AbaAtiva = ABAS_FISIOTERAPEUTA.includes(atual)
            ? 'login'
            : atual;
          salvarAba(proxima);
          return proxima;
        });
      }
    });

    return () => {
      ativo = false;
      subscription.unsubscribe();
    };
  }, []);

  const estaLogado = Boolean(session);
  const contaRealEhDev = estaLogado && tipoPerfil === 'dev';
  const perfilEfetivo: VisaoAtiva = contaRealEhDev ? visaoSimulada : tipoPerfil;

  const ehFisioterapeuta =
    estaLogado &&
    (perfilEfetivo === 'fisioterapeuta' || perfilEfetivo === 'dev');
  const ehPaciente = estaLogado && perfilEfetivo === 'paciente';

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (!ehFisioterapeuta) return;
        e.preventDefault();
        setBuscaAberta((prev) => !prev);
      } else if (e.key === 'Escape') {
        setBuscaAberta(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ehFisioterapeuta]);

  useEffect(() => {
    if (!buscaAberta || !ehFisioterapeuta) return;
    let ativo = true;

    async function buscar() {
      setCarregandoBusca(true);
      const q = termoBusca.trim();
      const queryBuilder = supabase
        .from('pacientes')
        .select('id, nome_completo, telefone')
        .order('nome_completo', { ascending: true })
        .limit(8);

      const { data } = q
        ? await queryBuilder.ilike('nome_completo', `%${q}%`)
        : await queryBuilder;

      if (ativo) {
        setPacientesBusca(data ?? []);
        setCarregandoBusca(false);
      }
    }

    const handle = window.setTimeout(() => void buscar(), 160);
    return () => {
      ativo = false;
      window.clearTimeout(handle);
    };
  }, [buscaAberta, termoBusca, ehFisioterapeuta]);

  const resultadosBusca = useMemo(() => pacientesBusca, [pacientesBusca]);

  function alterarVisaoDev(novaVisao: VisaoAtiva) {
    setVisaoSimulada(novaVisao);
    if (novaVisao === 'paciente') {
      atualizarAba(ABAS_PACIENTE.includes(abaAtiva) ? abaAtiva : 'agenda');
    } else {
      atualizarAba(abaAtiva === 'login' ? 'cadastro' : abaAtiva);
    }
    mostrarToast(`Visão alterada para ${novaVisao}`);
  }

  function podeAcessarAba(destino: AbaAtiva): boolean {
    if (destino === 'mural') return true;
    if (destino === 'login') return !estaLogado;
    if (!estaLogado) return false;
    if (ehFisioterapeuta) return true;
    return ABAS_PACIENTE.includes(destino);
  }

  function selecionarAba(destino: AbaAtiva) {
    if (!session && ABAS_FISIOTERAPEUTA.includes(destino)) {
      atualizarAba('login');
      if (isMobile) {
        atualizarMenuMobile(false);
      }
      return;
    }

    if (!podeAcessarAba(destino)) {
      atualizarAba(ehPaciente ? 'agenda' : 'mural');
      if (isMobile) {
        atualizarMenuMobile(false);
      }
      return;
    }

    atualizarAba(destino);
    if (isMobile) {
      atualizarMenuMobile(false);
    }
  }

  function abrirTelaLoginMobile() {
    atualizarAba('login');
    if (isMobile) {
      atualizarMenuMobile(false);
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    atualizarAba('mural');
    mostrarToast('Sessão encerrada.');
    if (isMobile) {
      atualizarMenuMobile(true);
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

  const espacoAureoBase = Math.round(10 * PHI); // ~16px
  const larguraCentralAureaPct = `${(100 / PHI).toFixed(1)}%`; // ~61.8%
  const mostrarMenuPublicoOuFisio = !estaLogado || ehFisioterapeuta;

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
                  {contaRealEhDev && visaoSimulada !== 'dev'
                    ? `Visão ${visaoSimulada === 'fisioterapeuta' ? 'Fisioterapeuta' : 'Paciente'} (Dev)`
                    : perfilEfetivo === 'dev'
                      ? 'Área do Desenvolvedor'
                      : perfilEfetivo === 'fisioterapeuta'
                        ? 'Área do Fisioterapeuta'
                        : ehPaciente
                          ? 'Área do Paciente'
                          : 'Gestão Clínica & Mural'}
                </p>
              </div>
            </div>
            {estaLogado && (
              <div className="welcome-badge">
                <span>Olá, {primeiroNome}! 👋</span>
              </div>
            )}
          </div>

          {contaRealEhDev && (
            <div className="card" style={{ marginBottom: 0 }}>
              <strong style={{ display: 'block', fontSize: '0.84rem' }}>
                Ver como:
              </strong>
              <div className="actions-group" style={{ marginTop: '8px' }}>
                <button
                  type="button"
                  className={`btn ${visaoSimulada === 'dev' ? 'btn-primary' : ''}`}
                  onClick={() => alterarVisaoDev('dev')}
                  disabled={visaoSimulada === 'dev'}
                >
                  Dev
                </button>
                <button
                  type="button"
                  className={`btn ${visaoSimulada === 'fisioterapeuta' ? 'btn-primary' : ''}`}
                  onClick={() => alterarVisaoDev('fisioterapeuta')}
                  disabled={visaoSimulada === 'fisioterapeuta'}
                >
                  Fisio
                </button>
                <button
                  type="button"
                  className={`btn ${visaoSimulada === 'paciente' ? 'btn-primary' : ''}`}
                  onClick={() => alterarVisaoDev('paciente')}
                  disabled={visaoSimulada === 'paciente'}
                >
                  Paciente
                </button>
              </div>
            </div>
          )}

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

          <nav
            className="tabs-nav"
            aria-label="Navegação principal"
            style={
              isMobile && mostrarMenuPublicoOuFisio
                ? {
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: `${espacoAureoBase}px`,
                  }
                : undefined
            }
          >
            {mostrarMenuPublicoOuFisio && (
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
              className={`tab-btn menu-card ${abaAtiva === 'mural' ? 'active' : ''}`}
              onClick={() => selecionarAba('mural')}
              disabled={!isMobile && abaAtiva === 'mural'}
            >
              <span className="menu-card-icon">📌</span>
              <span className="menu-card-title">Mural</span>
              <span className="menu-card-desc">
                Notícias, Avisos &amp; Fotos
              </span>
            </button>

            {mostrarMenuPublicoOuFisio && (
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
                  style={
                    isMobile
                      ? {
                          gridColumn: '1 / -1',
                          width: larguraCentralAureaPct,
                          minWidth: '220px',
                          maxWidth: '100%',
                          justifySelf: 'center',
                        }
                      : undefined
                  }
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
                Entrar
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
          <div
            className="mobile-back-bar"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              marginBottom: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {isMobile && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => atualizarMenuMobile(true)}
                >
                  ← Voltar ao menu
                </button>
              )}
              <strong style={{ fontSize: '1rem' }}>
                {TITULOS_ABAS[abaAtiva]}
              </strong>
            </div>

            {ehFisioterapeuta && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setTermoBusca('');
                    setBuscaAberta(true);
                  }}
                >
                  🔎 Buscar paciente (Ctrl+K)
                </button>
                <a
                  href="https://t.me/dafisioterapia_bot"
                  target="_blank"
                  rel="noreferrer"
                  className="btn"
                  style={{ textDecoration: 'none' }}
                >
                  🤖 Telegram Bot
                </a>
              </div>
            )}
          </div>

          {carregandoSessao ? (
            <p>Verificando sessão...</p>
          ) : (
            <>
              {abaAtiva === 'login' && !estaLogado && (
                <LoginView
                  onAcessarPublico={() => {
                    atualizarAba('mural');
                    if (isMobile) {
                      atualizarMenuMobile(false);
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
              {abaAtiva === 'mural' && <MuralView />}
              {abaAtiva === 'whatsapp' && ehFisioterapeuta && <WhatsAppView />}
              {abaAtiva === 'notas_fiscais' && ehFisioterapeuta && (
                <NotasFiscaisView />
              )}
            </>
          )}
        </main>
      )}

      {buscaAberta && ehFisioterapeuta && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Busca rápida de pacientes"
          onClick={() => setBuscaAberta(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            padding: '72px 16px 16px',
            zIndex: 60,
          }}
        >
          <div
            className="card"
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '520px', margin: 0 }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '10px',
              }}
            >
              <strong>Busca rápida de pacientes</strong>
              <button
                type="button"
                className="btn"
                onClick={() => setBuscaAberta(false)}
              >
                ESC
              </button>
            </div>

            <input
              autoFocus
              type="search"
              value={termoBusca}
              onChange={(e) => setTermoBusca(e.target.value)}
              placeholder="Digite o nome do paciente..."
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '10px',
                border: '1px solid var(--border, #cbd5e1)',
                marginBottom: '10px',
              }}
            />

            {carregandoBusca ? (
              <p style={{ margin: 0, color: 'var(--muted)' }}>Buscando...</p>
            ) : resultadosBusca.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--muted)' }}>
                Nenhum paciente encontrado.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: '8px' }}>
                {resultadosBusca.map((p) => {
                  const telLimpo = p.telefone
                    ? limparTelefoneWhatsApp(p.telefone)
                    : '';
                  return (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '8px 10px',
                        borderRadius: '10px',
                        border: '1px solid var(--border, #e2e8f0)',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{p.nome_completo}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                          {p.telefone || 'Sem telefone'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => {
                            selecionarAba('cadastro');
                            setBuscaAberta(false);
                          }}
                        >
                          Cadastro
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => {
                            selecionarAba('agenda');
                            setBuscaAberta(false);
                          }}
                        >
                          Agenda
                        </button>
                        {telLimpo && (
                          <a
                            href={`https://wa.me/${telLimpo}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-success"
                            style={{ textDecoration: 'none' }}
                          >
                            Zap
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {toastMsg && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: '18px',
            right: '18px',
            background: '#0f172a',
            color: '#fff',
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '0.88rem',
            zIndex: 70,
            boxShadow: '0 10px 25px rgba(0, 0, 0, 0.25)',
          }}
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export default App;