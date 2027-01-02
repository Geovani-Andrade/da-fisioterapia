import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AgendaView } from './components/AgendaView';
import { FisiosPendentesView } from './components/FisiosPendentesView';
import { listarFisiosPendentes } from './services/clinicaService';
import { LandingView } from './components/LandingView';
import { FundoColagem } from './components/FundoColagem';
import { ListaEsperaView } from './components/ListaEsperaView';
import { LoginView, type ModoAcesso } from './components/LoginView';
import { SobreView } from './components/SobreView';
import { NovaSenhaView } from './components/NovaSenhaView';
import { MinhaNotaView } from './components/MinhaNotaView';
import { MeuCadastroPacienteView } from './components/MeuCadastroPacienteView';
import { resolverPacienteLogado } from './services/clinicaService';
import { MeuPerfilFisioView } from './components/MeuPerfilFisioView';
import { MuralView } from './components/MuralView';
import { NotasFiscaisView } from './components/NotasFiscaisView';
import { PacientesView } from './components/PacientesView';
import { SimuladorTributarioView } from './components/SimuladorTributarioView';
import { WhatsAppView } from './components/WhatsAppView';
import { supabase } from './services/supabase';
import { urlWhatsAppGeovani } from './utils/contato';

type AbaAtiva =
  | 'inicio'
  | 'cadastro'
  | 'financeiro'
  | 'agenda'
  | 'tributario'
  | 'mural'
  | 'whatsapp'
  | 'notas_fiscais'
  | 'minha_nota'
  | 'meu_cadastro'
  | 'fisios_pendentes'
  | 'meu_perfil'
  | 'lista_espera'
  | 'sobre'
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

interface ResumoDia {
  sessoesHoje: number;
  pendentes: number;
  pedidosNotaPendentes: number;
  previsto: number;
  proximo: { hora: string; paciente: string; tipo: string } | null;
  carregando: boolean;
}

type IconeNome =
  | 'agenda' | 'pacientes' | 'financeiro' | 'notas'
  | 'whatsapp' | 'simulador' | 'mural' | 'inicio' | 'busca';

function IconeMenu({ nome }: { nome: IconeNome }) {
  const paths: Record<IconeNome, ReactNode> = {
    agenda: (<><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18" /></>),
    pacientes: (<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5M16 5a3.5 3.5 0 0 1 0 7M17.5 15.3c2 .6 3.5 2.2 4 4.7" /></>),
    financeiro: (<><path d="M4 19V5" /><path d="M4 15c3-2 5 1 8-1s5 1 8-1V5c-3 2-5-1-8 1S7 5 4 7" /></>),
    notas: (<><path d="M6 3h9l4 4v14H6z" /><path d="M15 3v4h4M9 12h6M9 16h6" /></>),
    whatsapp: (<path d="M21 12a9 9 0 1 1-4-7.5L21 4l-1 4a9 9 0 0 1 1 4z" />),
    simulador: (<><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01" /></>),
    mural: (<><path d="M5 4h14v16H5z" /><path d="M9 8h6M9 12h6" /></>),
    inicio: (<path d="m3 11 9-8 9 8v9H14v-6H10v6H3z" />),
    busca: (<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>),
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[nome]}
    </svg>
  );
}

const EMAIL_DEV = 'geovani.95.ga@gmail.com';
const CHAVE_ABA_STORAGE = 'da_fisio_aba_ativa_v1';
const CHAVE_MENU_MOBILE_STORAGE = 'da_fisio_menu_mobile_v1';

const TITULOS_ABAS: Record<AbaAtiva, string> = {
  inicio: 'Viver Melhor Fisioterapia',
  cadastro: 'Cadastro & Prontuários',
  financeiro: 'Controle Financeiro',
  agenda: 'Agenda / Calendário',
  tributario: 'Simulador PF x PJ',
  mural: 'Mural da Clínica',
  whatsapp: 'WhatsApp',
  notas_fiscais: 'Notas Fiscais',
  minha_nota: 'Nota Fiscal',
  meu_cadastro: 'Meu cadastro',
  fisios_pendentes: 'Fisioterapeutas aguardando aprovação',
  meu_perfil: 'Meu perfil público',
  lista_espera: 'Lista de espera',
  sobre: 'Conheça a Viver Melhor',
  login: 'Entrar',
};

const TODAS_ABAS: AbaAtiva[] = [
  'inicio',
  'cadastro',
  'financeiro',
  'agenda',
  'tributario',
  'mural',
  'whatsapp',
  'notas_fiscais',
  'minha_nota',
  'meu_cadastro',
  'fisios_pendentes',
  'meu_perfil',
  'lista_espera',
  'sobre',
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

const ABAS_PACIENTE: AbaAtiva[] = ['agenda', 'minha_nota', 'meu_cadastro', 'mural'];
const ABAS_COM_BUSCA: AbaAtiva[] = ['agenda', 'financeiro'];
const ABAS_COM_TITULO_PROPRIO: AbaAtiva[] = [
  'inicio',
  'agenda',
  'cadastro',
  'financeiro',
  'notas_fiscais',
  'whatsapp',
  'tributario',
  'mural',
  'minha_nota',
  'meu_cadastro',
  'fisios_pendentes',
  'meu_perfil',
  'lista_espera',
  'sobre',
];
const BREAKPOINT_MOBILE = 820;

function verificarTelaMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= BREAKPOINT_MOBILE;
}

function lerAbaSalva(): AbaAtiva | null {
  if (typeof window === 'undefined') return null;
  // Aba ativa só dura a sessão do navegador: ao fechar e reabrir, cai no Início.
  window.localStorage.removeItem(CHAVE_ABA_STORAGE);
  const salva = window.sessionStorage.getItem(CHAVE_ABA_STORAGE);
  if (salva && TODAS_ABAS.includes(salva as AbaAtiva)) return salva as AbaAtiva;
  return null;
}

function salvarAba(aba: AbaAtiva): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(CHAVE_ABA_STORAGE, aba);
}

// A aba salva fica no sessionStorage: dura a sessão do navegador.
// Recarregar ou sair para outro app e voltar (o celular pode recarregar
// a página ao retornar, sem ser "reload") mantém a tela onde a pessoa
// estava. Fechar e reabrir o navegador limpa a sessão e volta ao
// Início do papel.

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

type EstadoRecuperacaoSenha = 'nova-senha' | 'link-expirado' | null;

// O link "esqueci minha senha" do e-mail volta para a raiz do site com
// #access_token=...&type=recovery (ou #error=... se venceu/já foi usado).
function detectarRecuperacaoSenha(): EstadoRecuperacaoSenha {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  if (params.get('type') === 'recovery') return 'nova-senha';
  const erro = params.get('error_code') || params.get('error') || '';
  if (erro.includes('otp_expired') || erro.includes('access_denied')) {
    return 'link-expirado';
  }
  return null;
}

function limparHashRecuperacao() {
  window.history.replaceState(
    null,
    '',
    window.location.pathname + window.location.search,
  );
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
    if (token) return token.charAt(0).toUpperCase() + token.slice(1).toLowerCase();
  }
  return 'Usuário';
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [tipoPerfil, setTipoPerfil] = useState<TipoPerfilUsuario>('paciente');
  // Status de aprovação vindo só do banco (perfis). Null = sem linha/sem
  // status: para fisioterapeuta isso é pendente (fail-closed), nunca vem
  // dos metadados da conta.
  const [statusAprovacao, setStatusAprovacao] = useState<string | null>(null);
  const [statusCarregado, setStatusCarregado] = useState(false);
  const [fisiosPendentesCount, setFisiosPendentesCount] = useState(0);
  const [recarregarFilaTick, setRecarregarFilaTick] = useState(0);
  const [visaoSimulada, setVisaoSimulada] = useState<VisaoAtiva>('dev');
  const [nomePerfil, setNomePerfil] = useState<string>('');
  const [contatoFisio, setContatoFisio] = useState<ContatoFisioterapeuta | null>(null);
  // Vínculo forte conta↔paciente (perfis.paciente_id). Null = conta antiga
  // ainda sem vínculo; as telas usam a reserva por nome exato único.
  const [pacienteIdLogado, setPacienteIdLogado] = useState<string | null>(null);
  const [telefonePacienteLogado, setTelefonePacienteLogado] = useState<string | null>(null);
  const [carregandoSessao, setCarregandoSessao] = useState(true);
  const [isMobile, setIsMobile] = useState<boolean>(() => verificarTelaMobile());
  const [exibindoMenuMobile, setExibindoMenuMobile] = useState<boolean>(() => {
    if (!verificarTelaMobile()) return false;
    const salvo = lerMenuMobileSalvo();
    return salvo !== null ? salvo : true;
  });
  const [abaAtiva, setAbaAtiva] = useState<AbaAtiva>(() => lerAbaSalva() ?? 'inicio');
  const [recuperacaoSenha, setRecuperacaoSenha] =
    useState<EstadoRecuperacaoSenha>(() => detectarRecuperacaoSenha());
  const [loginInicial, setLoginInicial] = useState<{
    modo: ModoAcesso;
    tipo: 'paciente' | 'fisioterapeuta';
    fisioterapeutaId: string;
    chave: number;
  }>({ modo: 'login', tipo: 'paciente', fisioterapeutaId: '', chave: 0 });

  const [buscaAberta, setBuscaAberta] = useState(false);
  const [termoBusca, setTermoBusca] = useState('');
  const [pacientesBusca, setPacientesBusca] = useState<PacienteBuscaRapida[]>([]);
  const [carregandoBusca, setCarregandoBusca] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [resumoDia, setResumoDia] = useState<ResumoDia>({
    sessoesHoje: 0, pendentes: 0, pedidosNotaPendentes: 0, previsto: 0, proximo: null, carregando: true,
  });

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
          setExibindoMenuMobile(salvo !== null ? salvo : true);
        }
        if (!mobileAtual && anterior) setExibindoMenuMobile(false);
        return mobileAtual;
      });
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  async function carregarPerfilUsuario(sessaoAtual: Session | null) {
    if (!sessaoAtual) {
      setTipoPerfil('paciente');
      setStatusAprovacao(null);
      setStatusCarregado(false);
      setVisaoSimulada('dev');
      setNomePerfil('');
      setContatoFisio(null);
      setPacienteIdLogado(null);
      setTelefonePacienteLogado(null);
      return 'paciente' as TipoPerfilUsuario;
    }

    const emailAtual = (sessaoAtual.user.email || '').trim().toLowerCase();
    const metaTipo = sessaoAtual.user.user_metadata?.tipo_perfil;
    const metaNome = sessaoAtual.user.user_metadata?.nome_completo;

    // paciente_id é a coluna do vínculo forte; se o SQL dela ainda não
    // foi rodado no banco, a leitura antiga continua valendo.
    let { data } = await supabase
      .from('perfis')
      .select('tipo_perfil, nome_completo, status_aprovacao, paciente_id')
      .eq('id', sessaoAtual.user.id)
      .maybeSingle();
    if (!data) {
      const reserva = await supabase
        .from('perfis')
        .select('tipo_perfil, nome_completo, status_aprovacao')
        .eq('id', sessaoAtual.user.id)
        .maybeSingle();
      data = reserva.data as typeof data;
    }

    const tipoBancoOuMeta = data?.tipo_perfil || metaTipo;
    const perfilResolvido: TipoPerfilUsuario =
      emailAtual === EMAIL_DEV || tipoBancoOuMeta === 'dev'
        ? 'dev'
        : tipoBancoOuMeta === 'fisioterapeuta'
          ? 'fisioterapeuta'
          : 'paciente';

    const nomeResolvido = data?.nome_completo || metaNome || '';
    setTipoPerfil(perfilResolvido);
    setStatusAprovacao(
      (data as { status_aprovacao?: string | null } | null)
        ?.status_aprovacao ?? null,
    );
    setStatusCarregado(true);
    setVisaoSimulada(perfilResolvido === 'dev' ? 'dev' : perfilResolvido);
    setNomePerfil(nomeResolvido);

    if (perfilResolvido === 'paciente') {
      // Vínculo forte primeiro (perfis.paciente_id); nome exato único só
      // como reserva temporária de conta antiga sem vínculo.
      const eu = await resolverPacienteLogado();
      setPacienteIdLogado(eu?.viaNome ? null : eu?.pacienteId ?? null);
      setTelefonePacienteLogado(eu?.telefone ?? null);

      const fisioIdResolvido = eu?.fisioterapeutaId || null;
      let nomeFisio = eu?.fisioterapeutaNome || null;
      let whatsFisio = eu?.fisioterapeutaWhatsapp || null;

      if (fisioIdResolvido) {
        const { data: perfilFisio } = await supabase
          .from('perfis')
          .select('nome_completo, telefone')
          .eq('id', fisioIdResolvido)
          .maybeSingle();
        if (perfilFisio?.nome_completo) nomeFisio = perfilFisio.nome_completo;
        if (perfilFisio?.telefone) whatsFisio = perfilFisio.telefone;
      }

      setContatoFisio(
        nomeFisio || whatsFisio
          ? { nome: nomeFisio || 'Fisioterapeuta responsável', whatsapp: whatsFisio || null }
          : null,
      );
    } else {
      setContatoFisio(null);
      setPacienteIdLogado(null);
      setTelefonePacienteLogado(null);
    }
    return perfilResolvido;
  }

  // Verdadeiro só até a primeira carga terminar: um SIGNED_IN emitido
  // nessa hora é a sessão restaurada ao recarregar, não um login novo,
  // e não pode jogar a pessoa de volta ao Início.
  const cargaInicialRef = useRef(true);

  useEffect(() => {
    let ativo = true;
    async function carregarSessaoInicial() {
      const { data } = await supabase.auth.getSession();
      if (!ativo) return;
      const sessaoAtual = data.session ?? null;
      setSession(sessaoAtual);
      const abaSalva = lerAbaSalva();

      if (sessaoAtual && detectarRecuperacaoSenha()) {
        // Voltou do link de senha nova: fica na tela de criar senha,
        // sem cair na agenda com a sessão temporária de recuperação.
        setCarregandoSessao(false);
        cargaInicialRef.current = false;
        return;
      }
      if (sessaoAtual) {
        const perfil = await carregarPerfilUsuario(sessaoAtual);
        if (!ativo) return;
        // Home do papel: no celular da fisio/dev é a tela Início (menu com
        // saudação e resumo do dia); o conteúdo por trás dela é a Agenda.
        // Paciente cai na Minha Agenda. Nunca em Pacientes.
        const manterAbaSalva =
          abaSalva && abaSalva !== 'login' && abaSalva !== 'inicio';
        if (manterAbaSalva) {
          atualizarAba(
            perfil === 'paciente' && !ABAS_PACIENTE.includes(abaSalva)
              ? 'agenda'
              : abaSalva,
          );
          // Voltou para uma tela de trabalho: o menu do celular não
          // pode cobrir o formulário que estava aberto.
          if (verificarTelaMobile()) atualizarMenuMobile(false);
        } else {
          atualizarAba('agenda');
          if (verificarTelaMobile()) {
            atualizarMenuMobile(perfil !== 'paciente');
          }
        }
      } else {
        // Deslogado: página de entrada é o padrão; Mural, Lista de
        // espera e Sobre salvos continuam.
        atualizarAba(
          abaSalva === 'mural' ||
            abaSalva === 'lista_espera' ||
            abaSalva === 'sobre'
            ? abaSalva
            : 'inicio',
        );
        if (verificarTelaMobile()) atualizarMenuMobile(false);
      }
      setCarregandoSessao(false);
      cargaInicialRef.current = false;
    }
    void carregarSessaoInicial();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento, novaSessao) => {
      if (!ativo) return;
      if (evento === 'PASSWORD_RECOVERY') {
        setSession(novaSessao);
        setRecuperacaoSenha('nova-senha');
        setCarregandoSessao(false);
        return;
      }
      setSession(novaSessao);
      if (novaSessao) {
        const eraCargaInicial = cargaInicialRef.current;
        void carregarPerfilUsuario(novaSessao).then((perfil) => {
          if (!ativo) return;
          // Login novo sempre cai no Início/home do papel, mesmo que a
          // sessão anterior do navegador tenha parado em outra página
          // (ex.: Pacientes). Renovar o token não muda a página.
          if (evento === 'SIGNED_IN' && !eraCargaInicial) {
            atualizarAba('agenda');
            if (verificarTelaMobile()) {
              atualizarMenuMobile(perfil !== 'paciente');
            }
            return;
          }
          setAbaAtiva((atual) => {
            let proxima: AbaAtiva = atual;
            if (atual === 'login' || atual === 'inicio') {
              proxima = 'agenda';
            } else if (perfil === 'paciente' && !ABAS_PACIENTE.includes(atual)) {
              proxima = 'agenda';
            }
            salvarAba(proxima);
            return proxima;
          });
        });
      } else {
        setTipoPerfil('paciente');
        setStatusAprovacao(null);
        setStatusCarregado(false);
        setVisaoSimulada('dev');
        setNomePerfil('');
        setContatoFisio(null);
        setPacienteIdLogado(null);
        setTelefonePacienteLogado(null);
        setAbaAtiva((atual) => {
          const proxima: AbaAtiva =
            atual === 'inicio' ||
            atual === 'mural' ||
            atual === 'login' ||
            atual === 'lista_espera' ||
            atual === 'sobre'
              ? atual
              : 'inicio';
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
  const fisioAguardando =
    estaLogado &&
    !contaRealEhDev &&
    tipoPerfil === 'fisioterapeuta' &&
    statusCarregado &&
    statusAprovacao !== 'aprovado';
  const ehFisioterapeuta =
    estaLogado &&
    (perfilEfetivo === 'dev' ||
      (perfilEfetivo === 'fisioterapeuta' &&
        (contaRealEhDev || statusAprovacao === 'aprovado')));
  const podeVerFilaFisios = contaRealEhDev && visaoSimulada === 'dev';
  const ehPaciente = estaLogado && perfilEfetivo === 'paciente';

  useEffect(() => {
    if (!ehFisioterapeuta) return;
    let ativo = true;
    async function carregarResumoDia() {
      const agora = new Date();
      const inicioDia = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
      const fimDia = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1);
      const [{ data: sessoes }, { count: pendentesCount }, pedidosNota] = await Promise.all([
        supabase
          .from('atendimentos')
          .select('id, data_hora, status, valor, tipo_atendimento, pacientes(nome_completo)')
          .gte('data_hora', inicioDia.toISOString())
          .lt('data_hora', fimDia.toISOString())
          .order('data_hora', { ascending: true }),
        supabase
          .from('solicitacoes_agendamento')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'pendente'),
        supabase
          .from('pedidos_nota_fiscal')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'pendente'),
      ]);
      if (!ativo) return;
      type LinhaResumo = {
        data_hora: string; status: string; valor: number | null;
        tipo_atendimento: string | null;
        pacientes: { nome_completo: string } | { nome_completo: string }[] | null;
      };
      const lista = ((sessoes ?? []) as unknown as LinhaResumo[])
        .filter((item) => item.status !== 'cancelado');
      const proxima = lista.find(
        (item) => item.status === 'agendado' && new Date(item.data_hora) >= agora,
      );
      const pacienteProximo = Array.isArray(proxima?.pacientes)
        ? proxima?.pacientes[0]?.nome_completo
        : proxima?.pacientes?.nome_completo;
      setResumoDia({
        sessoesHoje: lista.length,
        pendentes: pendentesCount ?? 0,
        pedidosNotaPendentes: pedidosNota.error ? 0 : pedidosNota.count ?? 0,
        previsto: lista.reduce((acc, item) => acc + Number(item.valor ?? 0), 0),
        proximo: proxima
          ? {
              hora: new Date(proxima.data_hora).toLocaleTimeString('pt-BR', {
                hour: '2-digit', minute: '2-digit',
              }),
              paciente: pacienteProximo || 'Paciente',
              tipo: proxima.tipo_atendimento === 'domiciliar' ? 'Domiciliar' : 'Na clínica',
            }
          : null,
        carregando: false,
      });
    }
    void carregarResumoDia();
    return () => { ativo = false; };
  }, [ehFisioterapeuta, abaAtiva]);

  useEffect(() => {
    if (!podeVerFilaFisios) return;
    let ativo = true;
    listarFisiosPendentes()
      .then((lista) => {
        if (ativo) setFisiosPendentesCount(lista.length);
      })
      .catch(() => {
        if (ativo) setFisiosPendentesCount(0);
      });
    return () => {
      ativo = false;
    };
  }, [podeVerFilaFisios, recarregarFilaTick, abaAtiva]);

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
      const { data } = q ? await queryBuilder.ilike('nome_completo', `%${q}%`) : await queryBuilder;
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
    } else if (novaVisao === 'fisioterapeuta' && abaAtiva === 'fisios_pendentes') {
      atualizarAba('cadastro');
    } else {
      atualizarAba(abaAtiva === 'login' ? 'cadastro' : abaAtiva);
    }
    mostrarToast(`Visão alterada para ${novaVisao}`);
  }

  function podeAcessarAba(destino: AbaAtiva): boolean {
    if (destino === 'fisios_pendentes') return podeVerFilaFisios;
    if (
      destino === 'inicio' ||
      destino === 'mural' ||
      destino === 'lista_espera' ||
      destino === 'sobre'
    ) return true;
    if (destino === 'login') return !estaLogado;
    if (!estaLogado) return false;
    if (ehFisioterapeuta) return true;
    return ABAS_PACIENTE.includes(destino);
  }

  function selecionarAba(destino: AbaAtiva) {
    if (!session && ABAS_FISIOTERAPEUTA.includes(destino)) {
      atualizarAba('login');
      if (isMobile) atualizarMenuMobile(false);
      return;
    }
    if (!podeAcessarAba(destino)) {
      atualizarAba(ehPaciente ? 'agenda' : 'inicio');
      if (isMobile) atualizarMenuMobile(false);
      return;
    }
    atualizarAba(destino);
    if (isMobile) atualizarMenuMobile(false);
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    atualizarAba('inicio');
    mostrarToast('Sessão encerrada.');
    if (isMobile) atualizarMenuMobile(false);
  }

  function abrirAcesso(
    modo: ModoAcesso,
    tipo: 'paciente' | 'fisioterapeuta',
    fisioterapeutaId = '',
  ) {
    setLoginInicial((atual) => ({
      modo,
      tipo,
      fisioterapeutaId,
      chave: atual.chave + 1,
    }));
    atualizarAba('login');
    if (isMobile) atualizarMenuMobile(false);
  }

  const mostrarMenu = !isMobile || exibindoMenuMobile;
  const mostrarConteudo = !isMobile || !exibindoMenuMobile;
  const numeroFisioLimpo = contatoFisio?.whatsapp ? limparTelefoneWhatsApp(contatoFisio.whatsapp) : '';
  const primeiroNome = obterPrimeiroNome(
    nomePerfil,
    session?.user.user_metadata?.nome_completo,
    session?.user.email,
  );
  const mostrarMenuPublicoOuFisio = !estaLogado || ehFisioterapeuta;

  if (recuperacaoSenha) {
    return (
      <div className="app-shell">
        <main className="main-content">
          <NovaSenhaView
            linkExpirado={recuperacaoSenha === 'link-expirado'}
            onVoltarLogin={() => {
              limparHashRecuperacao();
              setRecuperacaoSenha(null);
              if (session) selecionarAba('agenda');
              else abrirAcesso('login', 'paciente');
            }}
            onPedirNovoLink={() => {
              limparHashRecuperacao();
              setRecuperacaoSenha(null);
              if (session) selecionarAba('agenda');
              else abrirAcesso('esqueci', 'paciente');
            }}
          />
        </main>
      </div>
    );
  }

  if (fisioAguardando) {
    const recusada = statusAprovacao === 'recusado';
    return (
      <div className="app-shell">
        <main className="main-content">
          <section
            className="card"
            style={{ maxWidth: '460px', margin: '48px auto', textAlign: 'center' }}
          >
            <h2 style={{ marginTop: 0 }}>
              {recusada
                ? 'Cadastro não aprovado'
                : 'Seu cadastro está aguardando aprovação'}
            </h2>
            <p style={{ color: 'var(--muted)' }}>
              {recusada
                ? 'Seu cadastro de fisioterapeuta não foi aprovado para a plataforma Viver Melhor Fisioterapia. Se achar que houve algum engano, fale com a gente.'
                : 'Recebemos seu cadastro de fisioterapeuta. Você entra na plataforma após a aprovação da Viver Melhor Fisioterapia. Se já foi aprovada, toque em atualizar.'}
            </p>
            <div
              style={{
                display: 'flex',
                gap: '8px',
                flexWrap: 'wrap',
                justifyContent: 'center',
                marginTop: '16px',
              }}
            >
              <a
                href={urlWhatsAppGeovani()}
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary"
                style={{ textDecoration: 'none', width: 'auto' }}
              >
                Falar com Geovani no WhatsApp
              </a>
              {!recusada && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => window.location.reload()}
                >
                  Já fui aprovada — atualizar
                </button>
              )}
              <button type="button" className="btn" onClick={handleLogout}>
                Sair
              </button>
            </div>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div
      className={`app-shell${
        !estaLogado && abaAtiva === 'inicio' ? ' app-shell-landing-publica' : ''
      }`}
    >
      {mostrarMenu && (
        <aside className="sidebar">
          <div className="sidebar-header">
            <div className="brand-row">
              <div className="brand-logo" aria-hidden="true">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M11 2a2 2 0 0 0-2 2v5H4a2 2 0 0 0-2 2v2c0 1.1.9 2 2 2h5v5c0 1.1.9 2 2 2h2a2 2 0 0 0 2-2v-5h5a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2h-5V4a2 2 0 0 0-2-2h-2z" />
                </svg>
              </div>
              <div>
                <h1>Viver Melhor Fisioterapia</h1>
                <p className="sidebar-subtitle">
                  {perfilEfetivo === 'dev'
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
                <span>Olá, {primeiroNome}!</span>
              </div>
            )}
          </div>

          {contaRealEhDev && (
            <div className="card" style={{ marginBottom: 0 }}>
              <strong style={{ display: 'block', fontSize: '0.84rem' }}>Ver como:</strong>
              <div className="actions-group" style={{ marginTop: '8px' }}>
                {(['dev', 'fisioterapeuta', 'paciente'] as VisaoAtiva[]).map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`btn ${visaoSimulada === v ? 'btn-primary' : ''}`}
                    onClick={() => alterarVisaoDev(v)}
                    disabled={visaoSimulada === v}
                  >
                    {v === 'dev' ? 'Dev' : v === 'fisioterapeuta' ? 'Fisio' : 'Paciente'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {ehFisioterapeuta && (
            <>
              <div className="home-greeting">
                <strong>Olá, {primeiroNome}!</strong>
                <span>
                  {new Date().toLocaleDateString('pt-BR', {
                    weekday: 'long', day: 'numeric', month: 'long',
                  })}
                </span>
              </div>
              <button
                type="button"
                className="home-search"
                onClick={() => { setTermoBusca(''); setBuscaAberta(true); }}
              >
                <IconeMenu nome="busca" />
                <span>Buscar paciente…</span>
              </button>
              <button
                type="button"
                className="daily-summary-card"
                onClick={() => selecionarAba('agenda')}
                aria-label="Abrir a agenda de hoje"
              >
                <span className="summary-label">Resumo do dia</span>
                <strong className="summary-next">
                  {resumoDia.carregando
                    ? 'Carregando seu dia…'
                    : resumoDia.proximo
                      ? `Próximo: ${resumoDia.proximo.hora} · ${resumoDia.proximo.paciente}`
                      : 'Nenhum atendimento restante hoje'}
                </strong>
                {resumoDia.proximo && (
                  <span className="summary-next-sub">{resumoDia.proximo.tipo}</span>
                )}
                <span className="summary-stats">
                  <span><b>{resumoDia.sessoesHoje}</b>sessões hoje</span>
                  <span><b>{resumoDia.pendentes}</b>solicitações pendentes</span>
                  <span>
                    <b>{resumoDia.previsto.toLocaleString('pt-BR', {
                      style: 'currency', currency: 'BRL', maximumFractionDigits: 0,
                    })}</b>
                    previsto no dia
                  </span>
                </span>
              </button>
            </>
          )}

          {ehPaciente && (
            <div className="card" style={{ marginBottom: 0 }}>
              <strong style={{ display: 'block', fontSize: '0.92rem' }}>Sua Fisioterapeuta</strong>
              {contatoFisio ? (
                <div style={{ marginTop: '6px', fontSize: '0.86rem' }}>
                  <div>{contatoFisio.nome}</div>
                  <div style={{ marginTop: '8px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {numeroFisioLimpo && (
                      <a
                        href={`https://wa.me/${numeroFisioLimpo}`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-primary"
                        style={{ textDecoration: 'none', width: 'auto' }}
                      >
                        WhatsApp da sua fisioterapeuta
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <p style={{ margin: '6px 0 0', fontSize: '0.84rem', color: 'var(--muted)' }}>
                  Nenhuma fisioterapeuta vinculada ao seu cadastro ainda.
                </p>
              )}
            </div>
          )}

          <nav className="tabs-nav" aria-label="Navegação principal">
            {mostrarMenuPublicoOuFisio && (
              <>
                <span className="menu-section">Dia a dia</span>
                {([
                  { aba: 'agenda', icone: 'agenda', titulo: 'Agenda', desc: 'Consultas, horários e plantões' },
                  { aba: 'cadastro', icone: 'pacientes', titulo: 'Pacientes', desc: 'Prontuários e equipe' },
                  { aba: 'financeiro', icone: 'financeiro', titulo: 'Financeiro', desc: 'Fluxo de caixa e resumos' },
                  { aba: 'notas_fiscais', icone: 'notas', titulo: 'Notas Fiscais', desc: 'Emissão e gestão de NFS-e' },
                ] as const).map((item) => (
                  <button
                    key={item.aba}
                    type="button"
                    className={`tab-btn menu-card ${abaAtiva === item.aba ? 'active' : ''}`}
                    onClick={() => selecionarAba(item.aba)}
                    disabled={!isMobile && abaAtiva === item.aba}
                  >
                    <span className="menu-card-icon"><IconeMenu nome={item.icone} /></span>
                    <span className="menu-card-title">{item.titulo}</span>
                    <span className="menu-card-desc">{item.desc}</span>
                    {item.aba === 'notas_fiscais' && ehFisioterapeuta && resumoDia.pedidosNotaPendentes > 0 && (
                      <span className="menu-badge">
                        {resumoDia.pedidosNotaPendentes} pedido{resumoDia.pedidosNotaPendentes > 1 ? 's' : ''} de nota
                      </span>
                    )}
                  </button>
                ))}

                <span className="menu-section">Comunicação</span>
                <button
                  type="button"
                  className={`tab-btn menu-card menu-card-wide ${abaAtiva === 'whatsapp' ? 'active' : ''}`}
                  onClick={() => selecionarAba('whatsapp')}
                  disabled={!isMobile && abaAtiva === 'whatsapp'}
                >
                  <span className="menu-card-icon"><IconeMenu nome="whatsapp" /></span>
                  <span className="menu-card-texts">
                    <span className="menu-card-title">WhatsApp</span>
                    <span className="menu-card-desc">Solicitações, lembretes e confirmações</span>
                  </span>
                  {ehFisioterapeuta && resumoDia.pendentes > 0 && (
                    <span className="menu-badge">{resumoDia.pendentes} pendente{resumoDia.pendentes > 1 ? 's' : ''}</span>
                  )}
                </button>

                {ehFisioterapeuta && (
                  <button
                    type="button"
                    className={`tab-btn menu-card menu-card-wide ${abaAtiva === 'meu_perfil' ? 'active' : ''}`}
                    onClick={() => selecionarAba('meu_perfil')}
                    disabled={!isMobile && abaAtiva === 'meu_perfil'}
                  >
                    <span className="menu-card-icon"><IconeMenu nome="pacientes" /></span>
                    <span className="menu-card-texts">
                      <span className="menu-card-title">Meu perfil público</span>
                      <span className="menu-card-desc">Foto, áreas de atuação e onde já trabalhou</span>
                    </span>
                  </button>
                )}
                <span className="menu-section">Gestão</span>
                {([
                  { aba: 'mural', icone: 'mural', titulo: 'Mural', desc: 'Notícias, avisos e fotos' },
                  ...(contaRealEhDev
                    ? [{ aba: 'inicio', icone: 'inicio', titulo: 'Página de entrada', desc: 'Como o público vê o site' } as const]
                    : []),
                  { aba: 'tributario', icone: 'simulador', titulo: 'Simulador PF x PJ', desc: 'Comparativo tributário' },
                ] as const).map((item) => (
                  <button
                    key={item.aba}
                    type="button"
                    className={`tab-btn menu-card menu-card-wide ${abaAtiva === item.aba ? 'active' : ''}`}
                    onClick={() => selecionarAba(item.aba)}
                    disabled={!isMobile && abaAtiva === item.aba}
                  >
                    <span className="menu-card-icon"><IconeMenu nome={item.icone} /></span>
                    <span className="menu-card-texts">
                      <span className="menu-card-title">{item.titulo}</span>
                      <span className="menu-card-desc">{item.desc}</span>
                    </span>
                  </button>
                ))}
                {podeVerFilaFisios && (
                  <button
                    type="button"
                    className={`tab-btn menu-card menu-card-wide ${abaAtiva === 'fisios_pendentes' ? 'active' : ''}`}
                    onClick={() => selecionarAba('fisios_pendentes')}
                    disabled={!isMobile && abaAtiva === 'fisios_pendentes'}
                  >
                    <span className="menu-card-icon"><IconeMenu nome="pacientes" /></span>
                    <span className="menu-card-texts">
                      <span className="menu-card-title">
                        Fisioterapeutas aguardando aprovação
                      </span>
                      <span className="menu-card-desc">
                        Aprovar ou recusar cadastros
                      </span>
                    </span>
                    {fisiosPendentesCount > 0 && (
                      <span className="menu-badge">
                        {fisiosPendentesCount} aguardando
                      </span>
                    )}
                  </button>
                )}
              </>
            )}

            {ehPaciente && (
              <>
                <button
                  type="button"
                  className={`tab-btn menu-card ${abaAtiva === 'agenda' ? 'active' : ''}`}
                  onClick={() => selecionarAba('agenda')}
                  disabled={!isMobile && abaAtiva === 'agenda'}
                >
                  <span className="menu-card-icon"><IconeMenu nome="agenda" /></span>
                  <span className="menu-card-title">Minha Agenda</span>
                  <span className="menu-card-desc">Meus horários e consultas</span>
                </button>
                <button
                  type="button"
                  className={`tab-btn menu-card ${abaAtiva === 'minha_nota' ? 'active' : ''}`}
                  onClick={() => selecionarAba('minha_nota')}
                  disabled={!isMobile && abaAtiva === 'minha_nota'}
                >
                  <span className="menu-card-icon"><IconeMenu nome="notas" /></span>
                  <span className="menu-card-title">Nota Fiscal</span>
                  <span className="menu-card-desc">Pedir a nota das minhas sessões</span>
                </button>
                <button
                  type="button"
                  className={`tab-btn menu-card ${abaAtiva === 'meu_cadastro' ? 'active' : ''}`}
                  onClick={() => selecionarAba('meu_cadastro')}
                  disabled={!isMobile && abaAtiva === 'meu_cadastro'}
                >
                  <span className="menu-card-icon"><IconeMenu nome="pacientes" /></span>
                  <span className="menu-card-title">Meu cadastro</span>
                  <span className="menu-card-desc">Meu WhatsApp e minha fisioterapeuta</span>
                </button>
                <button
                  type="button"
                  className={`tab-btn menu-card ${abaAtiva === 'mural' ? 'active' : ''}`}
                  onClick={() => selecionarAba('mural')}
                  disabled={!isMobile && abaAtiva === 'mural'}
                >
                  <span className="menu-card-icon"><IconeMenu nome="mural" /></span>
                  <span className="menu-card-title">Mural</span>
                  <span className="menu-card-desc">Notícias, avisos e fotos</span>
                </button>
              </>
            )}
          </nav>

          <div className="sidebar-auth-actions">
            {estaLogado ? (
              <button type="button" className="btn btn-logout" onClick={handleLogout}>
                Sair ({primeiroNome})
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => abrirAcesso('login', 'paciente')}
              >
                Entrar
              </button>
            )}
            <p style={{ margin: '12px 0 0', fontSize: '0.75rem', color: 'var(--muted)', textAlign: 'center' }}>
              Suporte da plataforma —{' '}
              <a
                href={urlWhatsAppGeovani()}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'inherit' }}
              >
                falar com Geovani
              </a>
              {' · '}
              <a href={`mailto:${EMAIL_DEV}`} style={{ color: 'inherit' }}>
                {EMAIL_DEV}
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
              display:
                (abaAtiva === 'inicio' ||
                  abaAtiva === 'lista_espera' ||
                  abaAtiva === 'sobre') &&
                !estaLogado
                  ? 'none'
                  : 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              marginBottom: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {isMobile && (
                <button type="button" className="btn" onClick={() => atualizarMenuMobile(true)}>
                  ← Voltar
                </button>
              )}
              {!ABAS_COM_TITULO_PROPRIO.includes(abaAtiva) && (
                <strong style={{ fontSize: '1rem' }}>{TITULOS_ABAS[abaAtiva]}</strong>
              )}
            </div>

            {ehFisioterapeuta && ABAS_COM_BUSCA.includes(abaAtiva) && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setTermoBusca('');
                    setBuscaAberta(true);
                  }}
                >
                  Buscar paciente
                </button>
              </div>
            )}
          </div>

          {carregandoSessao ? (
            <p>Verificando sessão...</p>
          ) : (
            <>
              {abaAtiva === 'inicio' && (
                <LandingView
                  estaLogado={estaLogado}
                  onSouPaciente={(fisioId) =>
                    abrirAcesso('cadastro', 'paciente', fisioId ?? '')
                  }
                  onSouFisioterapeuta={() =>
                    abrirAcesso('cadastro', 'fisioterapeuta')
                  }
                  onEntrar={() => abrirAcesso('login', 'paciente')}
                  onMural={() => selecionarAba('mural')}
                  onListaEspera={() => selecionarAba('lista_espera')}
                  onSobre={() => selecionarAba('sobre')}
                  onVoltarSistema={() =>
                    selecionarAba('agenda')
                  }
                />
              )}
              {abaAtiva === 'lista_espera' && !estaLogado && (
                <ListaEsperaView onVoltar={() => selecionarAba('inicio')} />
              )}
              {abaAtiva === 'sobre' && (
                <SobreView onVoltar={() => selecionarAba('inicio')} />
              )}
              {abaAtiva === 'login' && !estaLogado && (
                <LoginView
                  key={loginInicial.chave}
                  modoInicial={loginInicial.modo}
                  tipoInicial={loginInicial.tipo}
                  fisioterapeutaInicialId={loginInicial.fisioterapeutaId}
                  onAcessarPublico={() => {
                    atualizarAba('inicio');
                    if (isMobile) atualizarMenuMobile(false);
                  }}
                />
              )}
              {abaAtiva === 'cadastro' && ehFisioterapeuta && <PacientesView modo="cadastro" />}
              {abaAtiva === 'financeiro' && ehFisioterapeuta && <PacientesView modo="financeiro" />}
              {abaAtiva === 'agenda' && ehFisioterapeuta && <AgendaView />}
              {abaAtiva === 'agenda' && ehPaciente && (
                <AgendaView
                  somenteLeituraPaciente
                  nomePacienteLogado={nomePerfil || session?.user.email || ''}
                  pacienteIdLogado={pacienteIdLogado}
                  telefonePacienteLogado={telefonePacienteLogado}
                  nomeFisioterapeutaPaciente={contatoFisio?.nome ?? undefined}
                />
              )}
              {abaAtiva === 'tributario' && ehFisioterapeuta && <SimuladorTributarioView />}
              {/* Mural público (deslogado) ganha o fundo em colagem das
                  telas públicas; logado, é tela de trabalho e fica limpo. */}
              {abaAtiva === 'mural' && estaLogado && <MuralView />}
              {abaAtiva === 'mural' && !estaLogado && (
                <div className="lp2-mural-publico">
                  <FundoColagem />
                  <MuralView />
                </div>
              )}
              {abaAtiva === 'whatsapp' && ehFisioterapeuta && <WhatsAppView />}
              {abaAtiva === 'notas_fiscais' && ehFisioterapeuta && <NotasFiscaisView />}
              {abaAtiva === 'meu_perfil' && ehFisioterapeuta && <MeuPerfilFisioView />}
              {abaAtiva === 'fisios_pendentes' && podeVerFilaFisios && (
                <FisiosPendentesView
                  onMudou={() => setRecarregarFilaTick((t) => t + 1)}
                />
              )}
              {abaAtiva === 'minha_nota' && ehPaciente && (
                <MinhaNotaView
                  nomePacienteLogado={nomePerfil || ''}
                  pacienteIdLogado={pacienteIdLogado}
                />
              )}
              {abaAtiva === 'meu_cadastro' && ehPaciente && (
                <MeuCadastroPacienteView />
              )}
            </>
          )}
        </main>
      )}

      {isMobile && ehFisioterapeuta && (
        <nav className="bottom-nav" aria-label="Navegação rápida">
          <button type="button" className={exibindoMenuMobile ? 'on' : ''}
            onClick={() => atualizarMenuMobile(true)}>
            <IconeMenu nome="inicio" /><span>Início</span>
          </button>
          <button type="button" className={!exibindoMenuMobile && abaAtiva === 'agenda' ? 'on' : ''}
            onClick={() => selecionarAba('agenda')}>
            <IconeMenu nome="agenda" /><span>Agenda</span>
          </button>
          <button type="button" className={!exibindoMenuMobile && abaAtiva === 'cadastro' ? 'on' : ''}
            onClick={() => selecionarAba('cadastro')}>
            <IconeMenu nome="pacientes" /><span>Pacientes</span>
          </button>
          <button type="button" className={!exibindoMenuMobile && abaAtiva === 'financeiro' ? 'on' : ''}
            onClick={() => selecionarAba('financeiro')}>
            <IconeMenu nome="financeiro" /><span>Financeiro</span>
          </button>
        </nav>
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
            background: 'rgba(45, 42, 38, 0.45)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            padding: '72px 16px 16px',
            zIndex: 60,
          }}
        >
          <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '520px', margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <strong>Busca rápida de pacientes</strong>
              <button type="button" className="btn" onClick={() => setBuscaAberta(false)}>
                ESC
              </button>
            </div>
            <input
              autoFocus
              type="search"
              value={termoBusca}
              onChange={(e) => setTermoBusca(e.target.value)}
              placeholder="Digite o nome do paciente..."
              style={{ marginBottom: '10px' }}
            />
            {carregandoBusca ? (
              <p style={{ margin: 0, color: 'var(--muted)' }}>Buscando...</p>
            ) : resultadosBusca.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--muted)' }}>Nenhum paciente encontrado.</p>
            ) : (
              <div style={{ display: 'grid', gap: '8px' }}>
                {resultadosBusca.map((p) => (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '8px 10px',
                      borderRadius: '12px',
                      border: '1px solid var(--border)',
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
                        style={{ width: 'auto' }}
                        onClick={() => {
                          selecionarAba('agenda');
                          setBuscaAberta(false);
                        }}
                      >
                        Agenda
                      </button>
                    </div>
                  </div>
                ))}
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
            background: 'var(--text)',
            color: '#fff',
            padding: '10px 14px',
            borderRadius: '14px',
            fontSize: '0.88rem',
            zIndex: 70,
          }}
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export default App;