import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  atualizarStatusAtendimento,
  bloquearHorario,
  criarSolicitacaoAgendamento,
  desbloquearHorario,
  listarAtendimentosMes,
  listarHorariosBloqueadosMes,
  listarResumoFinanceiroPacientes,
  reagendarAtendimento,
  registrarAtendimento,
  resolverPacienteLogado,
  type AtendimentoAgenda,
  type HorarioBloqueado,
} from '../services/clinicaService';
import type {
  ResumoFinanceiroPaciente,
  StatusAtendimento,
  TipoAtendimento,
} from '../types/clinica';
import { SeletorLocal, rotuloLocal } from './SeletorLocal';
import { gravarTelaSessao, lerTelaSessao } from '../utils/telaSessao';

type ModoPrincipal = 'agendar' | 'checar' | 'calendario';
type SubModoCalendario = 'grade' | 'lista';
type StatusExibicaoAgenda = 'agendado' | 'realizado' | 'cancelado' | 'faltou';

interface AgendaViewProps {
  somenteLeituraPaciente?: boolean;
  nomePacienteLogado?: string;
  /** Vínculo forte (perfis.paciente_id); null = conta antiga sem vínculo. */
  pacienteIdLogado?: string | null;
  telefonePacienteLogado?: string | null;
  /** Fisioterapeuta vinculada do paciente, para a confirmação da solicitação. */
  nomeFisioterapeutaPaciente?: string;
}

interface SnapshotDesfazerAgenda {
  descricao: string;
  atendimentoId: string;
  dataHoraAnterior: string;
  statusAnterior: StatusAtendimento;
  observacoesAnterior: string | null;
}

const HORAS_CHEIAS = Array.from({ length: 14 }, (_, i) => i + 7);
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const BREAKPOINT_MOBILE = 820;

function verificarTelaMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= BREAKPOINT_MOBILE;
}

function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function formatarNomeMaiusculo(nome: string): string {
  const minusculas = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  return nome
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((palavra, indice) => {
      if (!palavra) return '';
      if (indice > 0 && minusculas.has(palavra)) return palavra;
      return palavra.charAt(0).toUpperCase() + palavra.slice(1);
    })
    .join(' ');
}

function obterNomeCurtoMobile(nomeCompleto: string): string {
  const formatado = formatarNomeMaiusculo(nomeCompleto);
  const partes = formatado.split(/\s+/).filter(Boolean);
  if (partes.length <= 1) return formatado;
  return `${partes[0]} ${partes[partes.length - 1][0]}.`;
}

function formatarHoraCheia(hora: number): string {
  return `${String(hora).padStart(2, '0')}:00 horas`;
}

function formatarHoraDataIso(dataIso: string): string {
  const inicio = new Date(dataIso);
  return (
    inicio.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) +
    ' horas'
  );
}

function formatarHoraCurtaIso(dataIso: string): string {
  const inicio = new Date(dataIso);
  return inicio.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatarMoedaBr(valor: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(valor);
}

function chaveDataLocal(date: Date): string {
  const ano = date.getFullYear();
  const mes = String(date.getMonth() + 1).padStart(2, '0');
  const dia = String(date.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function montarDataHoraIsoDiaHora(chaveIso: string, hora: number): string | null {
  const [anoParte, mesParte, diaParte] = chaveIso.split('-').map(Number);
  if (!anoParte || !mesParte || !diaParte) return null;
  return new Date(anoParte, mesParte - 1, diaParte, hora, 0, 0, 0).toISOString();
}

function formatarDataBr(chaveIso: string): string {
  const [anoParte, mesParte, diaParte] = chaveIso.split('-').map(Number);
  if (!anoParte || !mesParte || !diaParte) return chaveIso;
  return new Date(anoParte, mesParte - 1, diaParte).toLocaleDateString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatarDataExtenso(chaveIso: string): string {
  const [anoParte, mesParte, diaParte] = chaveIso.split('-').map(Number);
  if (!anoParte || !mesParte || !diaParte) return chaveIso;
  const texto = new Date(anoParte, mesParte - 1, diaParte).toLocaleDateString(
    'pt-BR',
    { weekday: 'long', day: 'numeric', month: 'long' },
  );
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function obterStatusExibicao(
  statusBanco: StatusAtendimento,
  dataHoraIso: string,
  agoraMs: number,
): StatusExibicaoAgenda {
  if (statusBanco === 'cancelado') return 'cancelado';
  if (statusBanco === 'faltou') return 'faltou';
  if (statusBanco === 'realizado') {
    return new Date(dataHoraIso).getTime() <= agoraMs ? 'realizado' : 'agendado';
  }
  return 'agendado';
}

function formatarStatusExibicao(status: StatusExibicaoAgenda): string {
  if (status === 'realizado') return 'Realizado';
  if (status === 'cancelado') return 'Cancelado';
  if (status === 'faltou') return 'Faltou';
  return 'Agendado';
}

function classeBadgeStatus(status: StatusExibicaoAgenda): string {
  if (status === 'realizado') return 'badge badge-realizado';
  if (status === 'cancelado') return 'badge badge-cancelado';
  if (status === 'faltou') return 'badge badge-faltou';
  return 'badge badge-agendado';
}


/** Selo da resposta ao lembrete de WhatsApp (Fase 1). */
function seloConfirmacao(item: {
  confirmacao_status?: string | null;
  confirmacao_resolvido_em?: string | null;
}): { texto: string; classe: string } | null {
  if (item.confirmacao_status === 'confirmado') {
    return { texto: 'Confirmado ✓', classe: 'badge badge-confirmado' };
  }
  if (item.confirmacao_resolvido_em) return null;
  if (item.confirmacao_status === 'remarcar_solicitado') {
    return { texto: 'Quer remarcar', classe: 'badge badge-quer-remarcar' };
  }
  if (item.confirmacao_status === 'cancelar_solicitado') {
    return { texto: 'Quer cancelar', classe: 'badge badge-quer-cancelar' };
  }
  return null;
}

function seloLocal(item: { tipo_atendimento?: string | null }) {
  const domicilio = item.tipo_atendimento === 'domiciliar';
  return (
    <span
      className={`badge ${domicilio ? 'badge-local-domicilio' : 'badge-local-clinica'}`}
    >
      {domicilio ? 'Domicílio' : 'Clínica'}
    </span>
  );
}

function dataInputPadrao(ano: number, mesIndexZero: number): string {
  const hoje = new Date();
  if (hoje.getFullYear() === ano && hoje.getMonth() === mesIndexZero) {
    return chaveDataLocal(hoje);
  }
  return `${ano}-${String(mesIndexZero + 1).padStart(2, '0')}-01`;
}

export function AgendaView({
  somenteLeituraPaciente = false,
  nomePacienteLogado = '',
  pacienteIdLogado = null,
  telefonePacienteLogado = null,
  nomeFisioterapeutaPaciente,
}: AgendaViewProps) {
  const hoje = new Date();
  const chaveHoje = chaveDataLocal(hoje);

  const [isMobile, setIsMobile] = useState<boolean>(() => verificarTelaMobile());
  // Lembra o modo da Agenda nesta sessão: se o Novo Agendamento estava
  // aberto e a página recarregou ao voltar de outro app, volta nele.
  const [modoAtivo, setModoAtivo] = useState<ModoPrincipal>(() => {
    const salvo = lerTelaSessao('agenda-modo');
    return salvo === 'agendar' || salvo === 'calendario' ? salvo : 'checar';
  });
  useEffect(() => {
    gravarTelaSessao('agenda-modo', modoAtivo);
  }, [modoAtivo]);
  const [ano, setAno] = useState<number>(hoje.getFullYear());
  const [mes, setMes] = useState<number>(hoje.getMonth());
  const [subModoCalendario, setSubModoCalendario] =
    useState<SubModoCalendario>('grade');
  const [agoraMs, setAgoraMs] = useState<number>(() => Date.now());

  const [pacientes, setPacientes] = useState<ResumoFinanceiroPaciente[]>([]);
  const [atendimentos, setAtendimentos] = useState<AtendimentoAgenda[]>([]);
  const [bloqueios, setBloqueios] = useState<HorarioBloqueado[]>([]);
  const [diaSelecionado, setDiaSelecionado] = useState<string>(() =>
    dataInputPadrao(hoje.getFullYear(), hoje.getMonth()),
  );
  const [horaBloqueioRapido, setHoraBloqueioRapido] = useState<number>(12);

  const [pacienteId, setPacienteId] = useState<string>('');
  const [dataAgendamento, setDataAgendamento] = useState<string>(() =>
    dataInputPadrao(hoje.getFullYear(), hoje.getMonth()),
  );
  const [horaCheia, setHoraCheia] = useState<number>(13);
  const [jaPago, setJaPago] = useState<boolean>(false);
  // Local DESTA sessão: pré-selecionado pela preferência do paciente,
  // mas a fisio sempre pode trocar na hora de agendar.
  const [localSessao, setLocalSessao] = useState<TipoAtendimento>('clinica');
  // Local escolhido pelo paciente ao solicitar horário.
  const [localSolicitacao, setLocalSolicitacao] =
    useState<TipoAtendimento>('clinica');
  // Hora que o paciente tocou para solicitar, aguardando a confirmação
  // (data, hora, fisioterapeuta e local) antes de enviar de verdade.
  const [confirmandoHora, setConfirmandoHora] = useState<number | null>(null);

  const [reagendandoItem, setReagendandoItem] =
    useState<AtendimentoAgenda | null>(null);
  const [novaDataReagendamento, setNovaDataReagendamento] =
    useState<string>('');
  const [novaHoraReagendamento, setNovaHoraReagendamento] =
    useState<number>(13);

  const [evolucaoAbertaId, setEvolucaoAbertaId] = useState<string | null>(null);
  const [textoEvolucao, setTextoEvolucao] = useState<string>('');
  const [evaDor, setEvaDor] = useState<string>('');

  const [menuAbertoId, setMenuAbertoId] = useState<string | null>(null);
  const [bloquearAberto, setBloquearAberto] = useState<boolean>(false);

  const [carregando, setCarregando] = useState<boolean>(true);
  const [salvando, setSalvando] = useState<boolean>(false);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagemSucesso, setMensagemSucesso] = useState<string | null>(null);
  const [snapshotDesfazer, setSnapshotDesfazer] =
    useState<SnapshotDesfazerAgenda | null>(null);

  useEffect(() => {
    function handleResize() {
      setIsMobile(verificarTelaMobile());
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (somenteLeituraPaciente && modoAtivo === 'agendar') {
      setModoAtivo('checar');
    }
  }, [somenteLeituraPaciente, modoAtivo]);

  useEffect(() => {
    const intervalo = window.setInterval(() => setAgoraMs(Date.now()), 30000);
    return () => window.clearInterval(intervalo);
  }, []);

  async function carregarAgenda() {
    try {
      setCarregando(true);
      setErro(null);
      setAgoraMs(Date.now());

      const [listaAtendimentos, listaBloqueios] = await Promise.all([
        listarAtendimentosMes(ano, mes),
        listarHorariosBloqueadosMes(ano, mes),
      ]);

      setBloqueios(listaBloqueios);

      if (somenteLeituraPaciente) {
        // Vínculo forte manda: só os atendimentos do próprio paciente.
        // Sem vínculo (conta antiga), reserva temporária por nome EXATO
        // (nunca pedaço de nome, para não misturar homônimos parecidos).
        const alvoNormalizado = normalizarTexto(nomePacienteLogado);
        const filtrados = pacienteIdLogado
          ? listaAtendimentos.filter(
              (item) => item.paciente_id === pacienteIdLogado,
            )
          : alvoNormalizado
            ? listaAtendimentos.filter(
                (item) =>
                  normalizarTexto(item.paciente_nome) === alvoNormalizado,
              )
            : [];
        setPacientes([]);
        setAtendimentos(filtrados);
      } else {
        const listaPacientes = await listarResumoFinanceiroPacientes();
        setPacientes(listaPacientes);
        setAtendimentos(listaAtendimentos);
        if (!pacienteId && listaPacientes.length > 0) {
          setPacienteId(listaPacientes[0].id);
          setLocalSessao(listaPacientes[0].tipo_atendimento);
        }
      }
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao carregar a agenda.');
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregarAgenda();
  }, [ano, mes, somenteLeituraPaciente, nomePacienteLogado, pacienteIdLogado]);

  // Solicitação do paciente: pré-seleciona o local pela preferência
  // do cadastro dele; ele troca se quiser outro local nesta sessão.
  useEffect(() => {
    if (!somenteLeituraPaciente) return;
    let ativo = true;
    void resolverPacienteLogado()
      .then((eu) => {
        if (ativo && eu?.tipoAtendimento === 'domiciliar') {
          setLocalSolicitacao('domiciliar');
        }
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [somenteLeituraPaciente]);

  function mudarMes(delta: number) {
    const novaData = new Date(ano, mes + delta, 1);
    const novoAno = novaData.getFullYear();
    const novoMes = novaData.getMonth();
    const padrao = dataInputPadrao(novoAno, novoMes);
    setAno(novoAno);
    setMes(novoMes);
    setDiaSelecionado(padrao);
    setDataAgendamento(padrao);
    setReagendandoItem(null);
    setEvolucaoAbertaId(null);
    setMenuAbertoId(null);
    setMensagemSucesso(null);
    setSnapshotDesfazer(null);
  }

  function selecionarDia(chave: string) {
    const [anoParte, mesParte] = chave.split('-').map(Number);
    if (!anoParte || !mesParte) return;
    setDiaSelecionado(chave);
    setDataAgendamento(chave);
    setReagendandoItem(null);
    setEvolucaoAbertaId(null);
    setMenuAbertoId(null);
    if (ano !== anoParte || mes !== mesParte - 1) {
      setAno(anoParte);
      setMes(mesParte - 1);
    }
  }

  function mudarDia(delta: number) {
    const [anoParte, mesParte, diaParte] = diaSelecionado.split('-').map(Number);
    if (!anoParte || !mesParte || !diaParte) return;
    const novaData = new Date(anoParte, mesParte - 1, diaParte + delta);
    selecionarDia(chaveDataLocal(novaData));
  }

  function abrirAgendar() {
    setDataAgendamento(diaSelecionado);
    const paciente = pacientes.find((p) => p.id === pacienteId);
    if (paciente) setLocalSessao(paciente.tipo_atendimento);
    setModoAtivo('agendar');
  }

  function trocarPacienteAgendamento(id: string) {
    setPacienteId(id);
    const paciente = pacientes.find((p) => p.id === id);
    // Pré-seleciona pela preferência; a fisio troca se esta sessão
    // for em outro local.
    if (paciente) setLocalSessao(paciente.tipo_atendimento);
  }

  const atendimentosPorDia = useMemo(() => {
    const mapa = new Map<string, AtendimentoAgenda[]>();
    for (const item of atendimentos) {
      const chave = chaveDataLocal(new Date(item.data_hora));
      const atual = mapa.get(chave) ?? [];
      atual.push(item);
      mapa.set(chave, atual);
    }
    return mapa;
  }, [atendimentos]);

  const bloqueiosPorDia = useMemo(() => {
    const mapa = new Map<string, HorarioBloqueado[]>();
    for (const item of bloqueios) {
      const chave = chaveDataLocal(new Date(item.data_hora));
      const atual = mapa.get(chave) ?? [];
      atual.push(item);
      mapa.set(chave, atual);
    }
    return mapa;
  }, [bloqueios]);

  const horariosVagosDia = useMemo(() => {
    const itensDia = atendimentosPorDia.get(diaSelecionado) ?? [];
    const bloqueiosDia = bloqueiosPorDia.get(diaSelecionado) ?? [];
    const horasOcupadas = new Set<number>();

    for (const item of itensDia) {
      if (item.status !== 'cancelado') {
        horasOcupadas.add(new Date(item.data_hora).getHours());
      }
    }
    for (const blq of bloqueiosDia) {
      horasOcupadas.add(new Date(blq.data_hora).getHours());
    }
    return HORAS_CHEIAS.filter((hora) => !horasOcupadas.has(hora));
  }, [atendimentosPorDia, bloqueiosPorDia, diaSelecionado]);

  const resumoDia = useMemo(() => {
    const itensDia = atendimentosPorDia.get(diaSelecionado) ?? [];
    const valorPorPaciente = new Map<string, number>();
    for (const p of pacientes) {
      valorPorPaciente.set(p.id, Number(p.valor_sessao ?? 0));
    }

    let realizadas = 0;
    let aRealizar = 0;
    let canceladas = 0;
    let previsto = 0;

    for (const item of itensDia) {
      const valor = Number(
        item.valor ?? valorPorPaciente.get(item.paciente_id) ?? 0,
      );
      const st = obterStatusExibicao(item.status, item.data_hora, agoraMs);
      if (st === 'cancelado') {
        canceladas++;
      } else if (st === 'realizado') {
        realizadas++;
        previsto += valor;
      } else {
        aRealizar++;
        previsto += valor;
      }
    }
    return { realizadas, aRealizar, canceladas, previsto };
  }, [atendimentosPorDia, diaSelecionado, pacientes, agoraMs]);

  async function handleBloquearHorarioDia(horaAlvo = horaBloqueioRapido) {
    if (somenteLeituraPaciente) return;
    const iso = montarDataHoraIsoDiaHora(diaSelecionado, horaAlvo);
    if (!iso) {
      setErro('Escolha uma data válida para bloquear o horário.');
      return;
    }
    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);
      await bloquearHorario(iso);
      setMensagemSucesso(
        `Horário de ${formatarHoraCheia(horaAlvo)} bloqueado em ${formatarDataBr(diaSelecionado)}.`,
      );
      await carregarAgenda();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao bloquear horário.');
    } finally {
      setSalvando(false);
    }
  }

  async function handleDesbloquearHorario(blq: HorarioBloqueado) {
    if (somenteLeituraPaciente) return;
    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);
      await desbloquearHorario(blq.id);
      setMensagemSucesso(
        `Horário de ${formatarHoraDataIso(blq.data_hora)} liberado.`,
      );
      await carregarAgenda();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao liberar horário.');
    } finally {
      setSalvando(false);
    }
  }

  async function handleSolicitarHorario(horaVaga: number) {
    const iso = montarDataHoraIsoDiaHora(diaSelecionado, horaVaga);
    if (!iso) {
      setErro('Data inválida para solicitar horário.');
      return;
    }
    const nomeSolicitante =
      formatarNomeMaiusculo(nomePacienteLogado) || 'Paciente';

    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);

      await criarSolicitacaoAgendamento({
        paciente_id: pacienteIdLogado,
        paciente_nome: nomeSolicitante,
        paciente_telefone: telefonePacienteLogado,
        data_hora: iso,
        tipo_atendimento: localSolicitacao,
      });

      setConfirmandoHora(null);
      setMensagemSucesso(
        `Solicitação enviada para ${formatarHoraCheia(horaVaga)} em ${formatarDataBr(diaSelecionado)}, ${localSolicitacao === 'domiciliar' ? 'em domicílio' : 'na clínica'}. A equipe recebeu sua solicitação e confirma pelo WhatsApp.`,
      );
      await carregarAgenda();
    } catch (err) {
      setErro(
        err instanceof Error
          ? err.message
          : 'Erro ao registrar solicitação de horário.',
      );
    } finally {
      setSalvando(false);
    }
  }

  const celulasGrade = useMemo(() => {
    const primeiroDia = new Date(ano, mes, 1);
    const ultimoDia = new Date(ano, mes + 1, 0);
    const inicioSemana = primeiroDia.getDay();
    const totalDias = ultimoDia.getDate();

    const celulas: Array<{ chave: string | null; dia: number | null }> = [];
    for (let i = 0; i < inicioSemana; i++) celulas.push({ chave: null, dia: null });
    for (let dia = 1; dia <= totalDias; dia++) {
      celulas.push({ chave: chaveDataLocal(new Date(ano, mes, dia)), dia });
    }
    return celulas;
  }, [ano, mes]);

  const diasComAtendimentoOrdenados = useMemo(
    () =>
      Array.from(atendimentosPorDia.entries()).sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    [atendimentosPorDia],
  );

  const proximoAtendimentoDia = useMemo(() => {
    const listaDia = atendimentosPorDia.get(diaSelecionado) ?? [];
    const ordenados = [...listaDia].sort(
      (a, b) => new Date(a.data_hora).getTime() - new Date(b.data_hora).getTime(),
    );
    return (
      ordenados.find((item) => {
        const st = obterStatusExibicao(item.status, item.data_hora, agoraMs);
        return st === 'agendado' || new Date(item.data_hora).getTime() >= agoraMs;
      }) ??
      ordenados[0] ??
      null
    );
  }, [atendimentosPorDia, diaSelecionado, agoraMs]);

  async function handleAgendar(e: FormEvent) {
    e.preventDefault();
    if (somenteLeituraPaciente) return;
    const paciente = pacientes.find((p) => p.id === pacienteId);
    if (!paciente) {
      setErro('Selecione um paciente para agendar.');
      return;
    }
    const [anoParte, mesParte, diaParte] = dataAgendamento.split('-').map(Number);
    if (!anoParte || !mesParte || !diaParte) {
      setErro('Informe uma data válida.');
      return;
    }
    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);
      setSnapshotDesfazer(null);

      const dataHoraLocal = new Date(
        anoParte,
        mesParte - 1,
        diaParte,
        horaCheia,
        0,
        0,
        0,
      );
      const hojeIso = new Date().toISOString().split('T')[0];

      await registrarAtendimento({
        paciente_id: paciente.id,
        data_hora: dataHoraLocal.toISOString(),
        duracao_minutos: 50,
        tipo_atendimento: localSessao,
        status: 'realizado',
        valor: paciente.valor_sessao,
        pago: jaPago,
        data_pagamento: jaPago ? hojeIso : null,
        observacoes: jaPago ? 'Sessão paga' : null,
      });

      const nomeFormatado = formatarNomeMaiusculo(paciente.nome_completo);
      setDiaSelecionado(dataAgendamento);
      setMensagemSucesso(
        `Sessão agendada para ${nomeFormatado} às ${formatarHoraCheia(horaCheia)}, ${localSessao === 'domiciliar' ? 'em domicílio' : 'na clínica'}.`,
      );
      await carregarAgenda();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao agendar atendimento.');
    } finally {
      setSalvando(false);
    }
  }

  function iniciarReagendamento(item: AtendimentoAgenda) {
    if (somenteLeituraPaciente) return;
    const dataAtual = new Date(item.data_hora);
    setReagendandoItem(item);
    setEvolucaoAbertaId(null);
    setNovaDataReagendamento(chaveDataLocal(dataAtual));
    setNovaHoraReagendamento(dataAtual.getHours());
    setErro(null);
    setMensagemSucesso(null);
  }

  async function handleConfirmarReagendamento(e: FormEvent) {
    e.preventDefault();
    if (somenteLeituraPaciente || !reagendandoItem) return;
    const [anoParte, mesParte, diaParte] = novaDataReagendamento
      .split('-')
      .map(Number);
    if (!anoParte || !mesParte || !diaParte) {
      setErro('Informe uma nova data válida para reagendar.');
      return;
    }
    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);

      const novaDataHoraLocal = new Date(
        anoParte,
        mesParte - 1,
        diaParte,
        novaHoraReagendamento,
        0,
        0,
        0,
      );

      await reagendarAtendimento(
        reagendandoItem.id,
        novaDataHoraLocal.toISOString(),
        reagendandoItem.observacoes,
      );

      const nomeFormatado = formatarNomeMaiusculo(reagendandoItem.paciente_nome);
      setSnapshotDesfazer({
        descricao: `Reagendamento de ${nomeFormatado}`,
        atendimentoId: reagendandoItem.id,
        dataHoraAnterior: reagendandoItem.data_hora,
        statusAnterior: reagendandoItem.status,
        observacoesAnterior: reagendandoItem.observacoes ?? null,
      });

      setDiaSelecionado(novaDataReagendamento);
      setDataAgendamento(novaDataReagendamento);
      setReagendandoItem(null);
      setMensagemSucesso(
        `Atendimento de ${nomeFormatado} reagendado para ${formatarDataBr(novaDataReagendamento)} às ${formatarHoraCheia(novaHoraReagendamento)}.`,
      );

      if (ano !== anoParte || mes !== mesParte - 1) {
        setAno(anoParte);
        setMes(mesParte - 1);
      } else {
        await carregarAgenda();
      }
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao reagendar atendimento.');
    } finally {
      setSalvando(false);
    }
  }

  async function handleReagendarMaisUmDia(item: AtendimentoAgenda) {
    if (somenteLeituraPaciente) return;
    const atual = new Date(item.data_hora);
    const proximo = new Date(
      atual.getFullYear(),
      atual.getMonth(),
      atual.getDate() + 1,
      atual.getHours(),
      atual.getMinutes(),
      0,
      0,
    );
    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);

      await reagendarAtendimento(item.id, proximo.toISOString(), item.observacoes);
      const nomeFormatado = formatarNomeMaiusculo(item.paciente_nome);
      setSnapshotDesfazer({
        descricao: `Movido +1 dia (${nomeFormatado})`,
        atendimentoId: item.id,
        dataHoraAnterior: item.data_hora,
        statusAnterior: item.status,
        observacoesAnterior: item.observacoes ?? null,
      });

      const chaveProx = chaveDataLocal(proximo);
      setDiaSelecionado(chaveProx);
      setMensagemSucesso(
        `${nomeFormatado} movido para ${formatarDataBr(chaveProx)} às ${formatarHoraDataIso(proximo.toISOString())}.`,
      );
      if (ano !== proximo.getFullYear() || mes !== proximo.getMonth()) {
        setAno(proximo.getFullYear());
        setMes(proximo.getMonth());
      } else {
        await carregarAgenda();
      }
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao mover atendimento.');
    } finally {
      setSalvando(false);
    }
  }

  async function handleConcluirAtendimento(item: AtendimentoAgenda) {
    if (somenteLeituraPaciente) return;
    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);
      await atualizarStatusAtendimento(item.id, 'realizado');

      const nomeFormatado = formatarNomeMaiusculo(item.paciente_nome);
      setSnapshotDesfazer({
        descricao: `Conclusão de ${nomeFormatado}`,
        atendimentoId: item.id,
        dataHoraAnterior: item.data_hora,
        statusAnterior: item.status,
        observacoesAnterior: item.observacoes ?? null,
      });
      setMensagemSucesso(`Sessão de ${nomeFormatado} marcada como realizada.`);
      await carregarAgenda();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao concluir atendimento.');
    } finally {
      setSalvando(false);
    }
  }

  function alternarEvolucao(item: AtendimentoAgenda) {
    if (somenteLeituraPaciente) return;
    if (evolucaoAbertaId === item.id) {
      setEvolucaoAbertaId(null);
      return;
    }
    setEvolucaoAbertaId(item.id);
    setTextoEvolucao(item.observacoes ?? '');
    setEvaDor('');
    setReagendandoItem(null);
    setErro(null);
    setMensagemSucesso(null);
  }

  async function handleSalvarEvolucao(item: AtendimentoAgenda) {
    if (somenteLeituraPaciente) return;
    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);

      const base = textoEvolucao.trim();
      const sufixoDor = evaDor.trim() ? ` [EVA: ${evaDor.trim()}/10]` : '';
      const evolucaoLimpa = `${base}${sufixoDor}`.trim() || null;

      await reagendarAtendimento(item.id, item.data_hora, evolucaoLimpa);
      setEvolucaoAbertaId(null);
      setMensagemSucesso(
        `Evolução salva para ${formatarNomeMaiusculo(item.paciente_nome)}.`,
      );
      await carregarAgenda();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao salvar evolução.');
    } finally {
      setSalvando(false);
    }
  }

  async function handleCancelarAtendimento(item: AtendimentoAgenda) {
    if (somenteLeituraPaciente) return;
    try {
      setErro(null);
      setMensagemSucesso(null);
      await atualizarStatusAtendimento(item.id, 'cancelado');

      const nomeFormatado = formatarNomeMaiusculo(item.paciente_nome);
      setSnapshotDesfazer({
        descricao: `Cancelamento de ${nomeFormatado}`,
        atendimentoId: item.id,
        dataHoraAnterior: item.data_hora,
        statusAnterior: item.status,
        observacoesAnterior: item.observacoes ?? null,
      });
      if (reagendandoItem?.id === item.id) setReagendandoItem(null);
      if (evolucaoAbertaId === item.id) setEvolucaoAbertaId(null);
      setMensagemSucesso(
        `Atendimento de ${nomeFormatado} marcado como cancelado.`,
      );
      await carregarAgenda();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao cancelar atendimento.');
    }
  }

  async function handleDesfazerUltimaAcao() {
    if (somenteLeituraPaciente || !snapshotDesfazer) return;
    try {
      setSalvando(true);
      setErro(null);
      await reagendarAtendimento(
        snapshotDesfazer.atendimentoId,
        snapshotDesfazer.dataHoraAnterior,
        snapshotDesfazer.observacoesAnterior,
      );
      await atualizarStatusAtendimento(
        snapshotDesfazer.atendimentoId,
        snapshotDesfazer.statusAnterior,
      );
      const anteriorData = new Date(snapshotDesfazer.dataHoraAnterior);
      setDiaSelecionado(chaveDataLocal(anteriorData));
      if (
        ano !== anteriorData.getFullYear() ||
        mes !== anteriorData.getMonth()
      ) {
        setAno(anteriorData.getFullYear());
        setMes(anteriorData.getMonth());
      }
      setMensagemSucesso(`Desfeito: ${snapshotDesfazer.descricao}.`);
      setSnapshotDesfazer(null);
      await carregarAgenda();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao desfazer ação.');
    } finally {
      setSalvando(false);
    }
  }

  const horasOcupadasAgendamento = useMemo(() => {
    const ocupadas = new Set<number>();
    for (const item of atendimentosPorDia.get(dataAgendamento) ?? []) {
      if (item.status !== 'cancelado') {
        ocupadas.add(new Date(item.data_hora).getHours());
      }
    }
    for (const blq of bloqueiosPorDia.get(dataAgendamento) ?? []) {
      ocupadas.add(new Date(blq.data_hora).getHours());
    }
    return ocupadas;
  }, [atendimentosPorDia, bloqueiosPorDia, dataAgendamento]);

  // Se o horario escolhido estiver ocupado no dia, pula para o primeiro livre.
  useEffect(() => {
    if (horasOcupadasAgendamento.has(horaCheia)) {
      const primeiroLivre = HORAS_CHEIAS.find(
        (h) => !horasOcupadasAgendamento.has(h),
      );
      if (primeiroLivre !== undefined) setHoraCheia(primeiroLivre);
    }
  }, [horasOcupadasAgendamento, horaCheia]);

  type ItemDia =
    | { tipo: 'atendimento'; item: AtendimentoAgenda }
    | { tipo: 'bloqueio'; blq: HorarioBloqueado };

  const itensDiaIntercalados = useMemo<ItemDia[]>(() => {
    const lista: ItemDia[] = [
      ...(atendimentosPorDia.get(diaSelecionado) ?? []).map(
        (item): ItemDia => ({ tipo: 'atendimento', item }),
      ),
      ...(bloqueiosPorDia.get(diaSelecionado) ?? []).map(
        (blq): ItemDia => ({ tipo: 'bloqueio', blq }),
      ),
    ];
    const horaDe = (entrada: ItemDia) =>
      new Date(
        entrada.tipo === 'atendimento'
          ? entrada.item.data_hora
          : entrada.blq.data_hora,
      ).getTime();
    return lista.sort((a, b) => horaDe(a) - horaDe(b));
  }, [atendimentosPorDia, bloqueiosPorDia, diaSelecionado]);

  const tituloMes = new Date(ano, mes, 1).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });
  const atendimentosDoDiaSelecionado =
    atendimentosPorDia.get(diaSelecionado) ?? [];
  const totalSessoesDia = atendimentosDoDiaSelecionado.filter(
    (item) => item.status !== 'cancelado',
  ).length;
  const proximoFuturo =
    proximoAtendimentoDia &&
    new Date(proximoAtendimentoDia.data_hora).getTime() >= agoraMs &&
    obterStatusExibicao(
      proximoAtendimentoDia.status,
      proximoAtendimentoDia.data_hora,
      agoraMs,
    ) === 'agendado'
      ? proximoAtendimentoDia
      : null;
  const subtituloDia = carregando
    ? 'Carregando…'
    : totalSessoesDia === 0
      ? 'Nenhuma sessão neste dia'
      : `${totalSessoesDia} ${totalSessoesDia === 1 ? 'sessão' : 'sessões'}${
          proximoFuturo
            ? ` · próximo às ${formatarHoraCurtaIso(proximoFuturo.data_hora)}`
            : ''
        }`;
  const todosHorariosOcupados = HORAS_CHEIAS.every((h) =>
    horasOcupadasAgendamento.has(h),
  );

  return (
    <section className="agenda2">
      <div className="agenda2-head">
        <h2>{somenteLeituraPaciente ? 'Minha Agenda' : 'Agenda'}</h2>
        {!somenteLeituraPaciente && modoAtivo !== 'agendar' && (
          <button
            type="button"
            className="btn btn-primary agenda2-btn-novo"
            onClick={abrirAgendar}
          >
            + Agendar
          </button>
        )}
      </div>

      <div className="agenda2-segmented" role="tablist" aria-label="Visão da agenda">
        <button
          type="button"
          role="tab"
          aria-selected={modoAtivo === 'checar'}
          className={modoAtivo === 'checar' ? 'on' : ''}
          onClick={() => setModoAtivo('checar')}
        >
          Dia
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={modoAtivo === 'calendario'}
          className={modoAtivo === 'calendario' ? 'on' : ''}
          onClick={() => setModoAtivo('calendario')}
        >
          Calendário
        </button>
      </div>

      {mensagemSucesso && (
        <div className="alert-success agenda2-alert" role="status">
          <span>{mensagemSucesso}</span>
          {!somenteLeituraPaciente && snapshotDesfazer && (
            <button
              type="button"
              className="btn"
              disabled={salvando}
              onClick={() => void handleDesfazerUltimaAcao()}
            >
              Desfazer
            </button>
          )}
        </div>
      )}
      {erro && (
        <div className="alert-error" role="alert">
          {erro}
        </div>
      )}

      {modoAtivo === 'checar' && (
        <>
          <div className="agenda2-datenav">
            <button
              type="button"
              className="agenda2-arrow"
              aria-label="Dia anterior"
              onClick={() => mudarDia(-1)}
            >
              ‹
            </button>
            <div className="agenda2-dateinfo">
              <strong>{formatarDataExtenso(diaSelecionado)}</strong>
              <span>{subtituloDia}</span>
            </div>
            <button
              type="button"
              className="agenda2-arrow"
              aria-label="Próximo dia"
              onClick={() => mudarDia(1)}
            >
              ›
            </button>
          </div>

          <div className="agenda2-daterow">
            {diaSelecionado !== chaveHoje && (
              <button
                type="button"
                className="btn agenda2-btn-hoje"
                onClick={() => selecionarDia(chaveHoje)}
              >
                Hoje
              </button>
            )}
            <label htmlFor="checar-data" className="agenda2-datelabel">
              Ir para
            </label>
            <input
              id="checar-data"
              type="date"
              className="agenda2-dateinput"
              value={diaSelecionado}
              onChange={(e) => {
                if (e.target.value) selecionarDia(e.target.value);
              }}
            />
          </div>

          {!somenteLeituraPaciente && (
            <div className="agenda2-summary">
              <div>
                <b>{resumoDia.realizadas}</b>
                <span>realizadas</span>
              </div>
              <div>
                <b>{resumoDia.aRealizar}</b>
                <span>a realizar</span>
              </div>
              <div>
                <b>{formatarMoedaBr(resumoDia.previsto)}</b>
                <span>previsto</span>
              </div>
              {resumoDia.canceladas > 0 && (
                <p className="agenda2-summary-cancel">
                  {resumoDia.canceladas}{' '}
                  {resumoDia.canceladas === 1 ? 'cancelada' : 'canceladas'}{' '}
                  neste dia
                </p>
              )}
            </div>
          )}

          {!somenteLeituraPaciente && reagendandoItem && (
            <form onSubmit={handleConfirmarReagendamento} className="card">
              <h3>
                Reagendar — {formatarNomeMaiusculo(reagendandoItem.paciente_nome)}
              </h3>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="reagenda-data">Nova data</label>
                  <input
                    id="reagenda-data"
                    type="date"
                    value={novaDataReagendamento}
                    onChange={(e) => setNovaDataReagendamento(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="reagenda-hora">Horário</label>
                  <select
                    id="reagenda-hora"
                    value={novaHoraReagendamento}
                    onChange={(e) =>
                      setNovaHoraReagendamento(Number(e.target.value))
                    }
                  >
                    {HORAS_CHEIAS.map((h) => (
                      <option key={h} value={h}>
                        {formatarHoraCheia(h)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="agenda2-formactions">
                <button
                  type="submit"
                  className="btn btn-primary agenda2-btn-auto"
                  disabled={salvando}
                >
                  {salvando ? 'Reagendando...' : 'Confirmar Reagendamento'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setReagendandoItem(null)}
                  disabled={salvando}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {somenteLeituraPaciente ? (
            <div className="card">
              <h3>Horários Vagos</h3>
              <SeletorLocal
                idBase="solicitacao-local"
                rotulo="Onde você quer ser atendido?"
                valor={localSolicitacao}
                onChange={setLocalSolicitacao}
              />
              {confirmandoHora !== null && (
                <div className="agenda2-confirmacao" role="group" aria-label="Confirmar solicitação">
                  <h4 style={{ margin: '8px 0' }}>Confirmar solicitação</h4>
                  <p style={{ margin: '4px 0' }}>
                    <strong>Data:</strong> {formatarDataBr(diaSelecionado)}
                  </p>
                  <p style={{ margin: '4px 0' }}>
                    <strong>Hora:</strong> {formatarHoraCheia(confirmandoHora)}
                  </p>
                  <p style={{ margin: '4px 0' }}>
                    <strong>Fisioterapeuta:</strong>{' '}
                    {nomeFisioterapeutaPaciente || 'equipe da Viver Melhor'}
                  </p>
                  <p style={{ margin: '4px 0' }}>
                    <strong>Local:</strong>{' '}
                    {localSolicitacao === 'domiciliar' ? 'Em domicílio' : 'Na clínica'}
                  </p>
                  <div className="agenda2-actions" style={{ marginTop: '10px' }}>
                    <button
                      type="button"
                      className="btn btn-primary agenda2-btn-auto"
                      disabled={salvando}
                      onClick={() => void handleSolicitarHorario(confirmandoHora)}
                    >
                      {salvando ? 'Enviando...' : 'Confirmar'}
                    </button>
                    <button
                      type="button"
                      className="btn agenda2-btn-auto"
                      disabled={salvando}
                      onClick={() => setConfirmandoHora(null)}
                    >
                      Voltar
                    </button>
                  </div>
                </div>
              )}
              {carregando ? (
                <p>Carregando horários vagos...</p>
              ) : horariosVagosDia.length === 0 ? (
                <p>Nenhum horário vago neste dia.</p>
              ) : (
                <ul className="agenda2-list">
                  {horariosVagosDia.map((horaVaga) => (
                    <li key={horaVaga} className="agenda2-item">
                      <div className="agenda2-time">
                        {String(horaVaga).padStart(2, '0')}:00
                      </div>
                      <div className="agenda2-body">
                        <div className="agenda2-name">
                          Horário livre
                          <span className="badge badge-pago">Vago</span>
                        </div>
                        <div className="agenda2-actions">
                          <button
                            type="button"
                            className="btn btn-primary agenda2-btn-auto"
                            disabled={salvando}
                            onClick={() => setConfirmandoHora(horaVaga)}
                          >
                            Solicitar este horário
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : carregando ? (
            <p className="agenda2-empty">Carregando atendimentos...</p>
          ) : itensDiaIntercalados.length === 0 ? (
            <div className="agenda2-empty">
              <p>Nenhum atendimento neste dia. Que tal aproveitar o espaço?</p>
              <button
                type="button"
                className="btn btn-primary agenda2-btn-auto"
                onClick={abrirAgendar}
              >
                Agendar sessão
              </button>
            </div>
          ) : (
            <ul className="agenda2-list">
              {itensDiaIntercalados.map((entrada) => {
                if (entrada.tipo === 'bloqueio') {
                  const blq = entrada.blq;
                  return (
                    <li key={`blq-${blq.id}`} className="agenda2-block">
                      <span>
                        {formatarHoraCurtaIso(blq.data_hora)} · Horário
                        bloqueado
                      </span>
                      <button
                        type="button"
                        className="agenda2-block-release"
                        disabled={salvando}
                        onClick={() => void handleDesbloquearHorario(blq)}
                      >
                        Liberar
                      </button>
                    </li>
                  );
                }

                const item = entrada.item;
                const statusExibicao = obterStatusExibicao(
                  item.status,
                  item.data_hora,
                  agoraMs,
                );
                const evolucaoAberta = evolucaoAbertaId === item.id;
                const menuAberto = menuAbertoId === item.id;
                const nomeFormatado = formatarNomeMaiusculo(item.paciente_nome);
                const atenuado =
                  statusExibicao === 'realizado' ||
                  statusExibicao === 'cancelado';

                return (
                  <li
                    key={item.id}
                    className={`agenda2-item${atenuado ? ' done' : ''}`}
                  >
                    <div className="agenda2-time">
                      {formatarHoraCurtaIso(item.data_hora)}
                    </div>
                    <div className="agenda2-body">
                      <div className="agenda2-name">
                        {nomeFormatado}
                        <span className={classeBadgeStatus(statusExibicao)}>
                          {formatarStatusExibicao(statusExibicao)}
                        </span>
                        {seloConfirmacao(item) && (
                          <span className={seloConfirmacao(item)!.classe}>
                            {seloConfirmacao(item)!.texto}
                          </span>
                        )}
                        {seloLocal(item)}
                        <span
                          className={`badge ${
                            item.pago ? 'badge-pago' : 'badge-pendente'
                          }`}
                        >
                          {item.pago ? 'Pago' : 'A Receber'}
                        </span>
                      </div>
                      {proximoFuturo?.id === item.id && (
                        <div className="agenda2-meta">
                          próximo atendimento
                        </div>
                      )}
                      {item.tipo_atendimento === 'domiciliar' &&
                        (item.paciente_endereco ||
                          item.paciente_ponto_referencia) && (
                          <div className="agenda2-endereco">
                            {item.paciente_endereco}
                            {item.paciente_ponto_referencia
                              ? ` (ref.: ${item.paciente_ponto_referencia})`
                              : ''}
                          </div>
                        )}

                      {statusExibicao !== 'cancelado' && (
                        <div className="agenda2-actions">
                          {statusExibicao !== 'realizado' && (
                            <button
                              type="button"
                              className="btn btn-primary agenda2-btn-auto"
                              disabled={salvando}
                              onClick={() =>
                                void handleConcluirAtendimento(item)
                              }
                            >
                              Concluir
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setMenuAbertoId(null);
                              alternarEvolucao(item);
                            }}
                          >
                            {evolucaoAberta ? 'Fechar Evolução' : 'Evolução'}
                          </button>
                          <button
                            type="button"
                            className="btn agenda2-btn-more"
                            aria-label={`Mais ações para ${nomeFormatado}`}
                            aria-expanded={menuAberto}
                            onClick={() =>
                              setMenuAbertoId(menuAberto ? null : item.id)
                            }
                          >
                            •••
                          </button>
                        </div>
                      )}

                      {menuAberto && statusExibicao !== 'cancelado' && (
                        <div className="agenda2-menu">
                          <button
                            type="button"
                            disabled={salvando}
                            onClick={() => {
                              setMenuAbertoId(null);
                              void handleReagendarMaisUmDia(item);
                            }}
                          >
                            +1 dia
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuAbertoId(null);
                              iniciarReagendamento(item);
                            }}
                          >
                            Reagendar
                          </button>
                          <button
                            type="button"
                            className="danger"
                            onClick={() => {
                              setMenuAbertoId(null);
                              void handleCancelarAtendimento(item);
                            }}
                          >
                            Cancelar atendimento
                          </button>
                        </div>
                      )}

                      {item.observacoes && !evolucaoAberta && (
                        <div className="agenda2-evolucao-texto">
                          <strong>Evolução:</strong> {item.observacoes}
                        </div>
                      )}

                      {evolucaoAberta && (
                        <div className="agenda2-evolucao-form">
                          <div className="agenda2-evolucao-grid">
                            <div>
                              <label htmlFor={`evolucao-${item.id}`}>
                                Evolução do atendimento
                              </label>
                              <textarea
                                id={`evolucao-${item.id}`}
                                rows={3}
                                value={textoEvolucao}
                                onChange={(e) =>
                                  setTextoEvolucao(e.target.value)
                                }
                                placeholder="Descreva o que foi feito na sessão de hoje..."
                              />
                            </div>
                            <div>
                              <label htmlFor={`eva-${item.id}`}>
                                Dor (EVA 0-10)
                              </label>
                              <input
                                id={`eva-${item.id}`}
                                type="number"
                                min={0}
                                max={10}
                                value={evaDor}
                                onChange={(e) => setEvaDor(e.target.value)}
                                placeholder="Ex.: 3"
                              />
                            </div>
                          </div>
                          <div className="agenda2-formactions">
                            <button
                              type="button"
                              className="btn btn-primary agenda2-btn-auto"
                              disabled={salvando}
                              onClick={() => void handleSalvarEvolucao(item)}
                            >
                              {salvando ? 'Salvando...' : 'Salvar Evolução'}
                            </button>
                            <button
                              type="button"
                              className="btn"
                              disabled={salvando}
                              onClick={() => setEvolucaoAbertaId(null)}
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {!somenteLeituraPaciente && (
            <div className="agenda2-blockbox">
              <button
                type="button"
                className="agenda2-blockbox-toggle"
                aria-expanded={bloquearAberto}
                onClick={() => setBloquearAberto(!bloquearAberto)}
              >
                {bloquearAberto
                  ? 'Fechar bloqueio de horário'
                  : 'Bloquear horário (almoço ou compromisso)'}
              </button>
              {bloquearAberto && (
                <div className="agenda2-blockbox-body">
                  <select
                    aria-label="Hora para bloquear"
                    value={horaBloqueioRapido}
                    onChange={(e) =>
                      setHoraBloqueioRapido(Number(e.target.value))
                    }
                  >
                    {HORAS_CHEIAS.map((h) => (
                      <option key={h} value={h}>
                        {formatarHoraCheia(h)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn"
                    disabled={salvando}
                    onClick={() => void handleBloquearHorarioDia()}
                  >
                    Bloquear Horário
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {modoAtivo === 'calendario' && (
        <div className="card">
          <div className="agenda2-cal-toolbar">
            <div className="agenda2-cal-nav">
              <button
                type="button"
                className="agenda2-arrow"
                aria-label="Mês anterior"
                onClick={() => mudarMes(-1)}
              >
                ‹
              </button>
              <strong className="agenda2-cal-title">{tituloMes}</strong>
              <button
                type="button"
                className="agenda2-arrow"
                aria-label="Próximo mês"
                onClick={() => mudarMes(1)}
              >
                ›
              </button>
            </div>

            <div className="agenda2-segmented agenda2-segmented-sm">
              <button
                type="button"
                aria-pressed={subModoCalendario === 'grade'}
                className={subModoCalendario === 'grade' ? 'on' : ''}
                onClick={() => setSubModoCalendario('grade')}
              >
                Grade
              </button>
              <button
                type="button"
                aria-pressed={subModoCalendario === 'lista'}
                className={subModoCalendario === 'lista' ? 'on' : ''}
                onClick={() => setSubModoCalendario('lista')}
              >
                Lista do Mês
              </button>
            </div>
          </div>

          {carregando ? (
            <p>Carregando calendário...</p>
          ) : subModoCalendario === 'grade' ? (
            <div className="calendar-grid">
              {DIAS_SEMANA.map((diaSemana) => (
                <div key={diaSemana} className="calendar-weekday">
                  {diaSemana}
                </div>
              ))}

              {celulasGrade.map((celula, idx) => {
                if (!celula.chave || !celula.dia) {
                  return <div key={`vazio-${idx}`} className="agenda2-cal-empty" />;
                }
                const itensDia = atendimentosPorDia.get(celula.chave) ?? [];
                const selecionada = celula.chave === diaSelecionado;
                const ehHoje = celula.chave === chaveHoje;

                return (
                  <button
                    type="button"
                    key={celula.chave}
                    onClick={() => {
                      selecionarDia(celula.chave!);
                      setModoAtivo('checar');
                    }}
                    className={`calendar-cell agenda2-cal-cell ${
                      selecionada ? 'selected' : ''
                    } ${ehHoje ? 'today' : ''}`}
                  >
                    <span className="calendar-day-num">{celula.dia}</span>
                    {itensDia.map((item) => {
                      const statusExibicao = obterStatusExibicao(
                        item.status,
                        item.data_hora,
                        agoraMs,
                      );
                      const jaRealizado = statusExibicao === 'realizado';
                      const nomeFormatado = formatarNomeMaiusculo(
                        item.paciente_nome,
                      );
                      const rotuloMobile = `${jaRealizado ? '✓' : ''}${formatarHoraCurtaIso(item.data_hora)} ${obterNomeCurtoMobile(item.paciente_nome)}`;

                      return (
                        <span
                          key={item.id}
                          className={`calendar-item ${
                            jaRealizado ? 'atendido' : ''
                          }`}
                          title={`${formatarHoraDataIso(item.data_hora)} — ${nomeFormatado}`}
                        >
                          {isMobile
                            ? rotuloMobile
                            : `${jaRealizado ? '✓ ' : ''}${formatarHoraDataIso(item.data_hora)} — ${nomeFormatado}`}
                        </span>
                      );
                    })}
                  </button>
                );
              })}
            </div>
          ) : diasComAtendimentoOrdenados.length === 0 ? (
            <p>Nenhum atendimento registrado neste mês.</p>
          ) : (
            <div>
              {diasComAtendimentoOrdenados.map(([chave, itens]) => (
                <div key={chave} className="agenda2-monthday">
                  <div className="agenda2-monthday-head">
                    <h4>{formatarDataBr(chave)}</h4>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        selecionarDia(chave);
                        setModoAtivo('checar');
                      }}
                    >
                      Ver dia
                    </button>
                  </div>
                  <ul className="agenda2-list">
                    {itens.map((item) => {
                      const statusExibicao = obterStatusExibicao(
                        item.status,
                        item.data_hora,
                        agoraMs,
                      );
                      return (
                        <li key={item.id} className="agenda2-item">
                          <div className="agenda2-time">
                            {formatarHoraCurtaIso(item.data_hora)}
                          </div>
                          <div className="agenda2-body">
                            <div className="agenda2-name">
                              {formatarNomeMaiusculo(item.paciente_nome)}
                              <span
                                className={classeBadgeStatus(statusExibicao)}
                              >
                                {formatarStatusExibicao(statusExibicao)}
                              </span>
                              {seloConfirmacao(item) && (
                                <span className={seloConfirmacao(item)!.classe}>
                                  {seloConfirmacao(item)!.texto}
                                </span>
                              )}
                              {seloLocal(item)}
                              {!somenteLeituraPaciente && (
                                <span
                                  className={`badge ${
                                    item.pago
                                      ? 'badge-pago'
                                      : 'badge-pendente'
                                  }`}
                                >
                                  {item.pago ? 'Pago' : 'A Receber'}
                                </span>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!somenteLeituraPaciente && modoAtivo === 'agendar' && (
        <form onSubmit={handleAgendar} className="card">
          <h3>Novo Agendamento</h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="agenda-paciente">Paciente</label>
              <select
                id="agenda-paciente"
                value={pacienteId}
                onChange={(e) => trocarPacienteAgendamento(e.target.value)}
              >
                {pacientes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatarNomeMaiusculo(p.nome_completo)} (
                    {rotuloLocal(p.tipo_atendimento)}
                    )
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="agenda-data">Data</label>
              <input
                id="agenda-data"
                type="date"
                value={dataAgendamento}
                onChange={(e) => {
                  if (e.target.value) selecionarDia(e.target.value);
                }}
                required
              />
            </div>
            <SeletorLocal
              idBase="agenda-local"
              valor={localSessao}
              onChange={setLocalSessao}
            />
            <div className="field">
              <label htmlFor="agenda-pagamento">Pagamento da sessão</label>
              <select
                id="agenda-pagamento"
                value={jaPago ? 'pago' : 'pendente'}
                onChange={(e) => setJaPago(e.target.value === 'pago')}
              >
                <option value="pendente">A receber (pendente)</option>
                <option value="pago">Sessão já paga</option>
              </select>
            </div>
          </div>

          <div className="field agenda2-chips-field">
            <span className="agenda2-chips-label" id="agenda-horario-label">
              Horário
            </span>
            {carregando ? (
              <p className="agenda2-chips-note">Carregando horários…</p>
            ) : (
              <div
                className="agenda2-chips"
                role="group"
                aria-labelledby="agenda-horario-label"
              >
                {HORAS_CHEIAS.map((h) => {
                  const ocupado = horasOcupadasAgendamento.has(h);
                  const selecionado = horaCheia === h;
                  return (
                    <button
                      key={h}
                      type="button"
                      className={`agenda2-chip${selecionado ? ' on' : ''}${
                        ocupado ? ' ocupado' : ''
                      }`}
                      disabled={ocupado}
                      aria-pressed={selecionado}
                      title={
                        ocupado
                          ? `${String(h).padStart(2, '0')}:00 ocupado`
                          : undefined
                      }
                      onClick={() => setHoraCheia(h)}
                    >
                      {String(h).padStart(2, '0')}:00
                      {ocupado && <small>ocupado</small>}
                    </button>
                  );
                })}
              </div>
            )}
            {!carregando && todosHorariosOcupados && (
              <p className="agenda2-chips-note">
                Todos os horários deste dia estão ocupados. Escolha outra data.
              </p>
            )}
          </div>

          <div className="agenda2-formactions">
            <button
              type="submit"
              className="btn btn-primary agenda2-btn-auto"
              disabled={
                salvando ||
                pacientes.length === 0 ||
                carregando ||
                horasOcupadasAgendamento.has(horaCheia)
              }
            >
              {salvando ? 'Salvando...' : 'Agendar Sessão'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setModoAtivo('checar')}
            >
              Voltar para o dia
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
