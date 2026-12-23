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
  type AtendimentoAgenda,
  type HorarioBloqueado,
} from '../services/clinicaService';
import type {
  ResumoFinanceiroPaciente,
  StatusAtendimento,
} from '../types/clinica';

type ModoPrincipal = 'agendar' | 'checar' | 'calendario';
type SubModoCalendario = 'grade' | 'lista';
type StatusExibicaoAgenda = 'agendado' | 'realizado' | 'cancelado' | 'faltou';

interface AgendaViewProps {
  somenteLeituraPaciente?: boolean;
  nomePacienteLogado?: string;
}

interface SnapshotDesfazerAgenda {
  descricao: string;
  atendimentoId: string;
  dataHoraAnterior: string;
  statusAnterior: StatusAtendimento;
  observacoesAnterior: string | null;
}

const PHI = 1.618;
const WHATSAPP_CLINICA_DDI = '5535998549075';
const HORAS_CHEIAS = Array.from({ length: 14 }, (_, i) => i + 7); // 07:00 às 20:00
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
      if (indice > 0 && minusculas.has(palavra)) {
        return palavra;
      }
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
    inicio.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    }) + ' horas'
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

function montarLinkWhatsAppPaciente(
  telefone: string | null | undefined,
  nomePaciente: string,
  chaveData: string,
  dataHoraIso: string,
): string | null {
  if (!telefone) return null;
  let digitos = telefone.replace(/\D/g, '');
  if (digitos.length < 10) return null;
  if (!digitos.startsWith('55')) digitos = `55${digitos}`;
  const hora = formatarHoraCurtaIso(dataHoraIso);
  const msg = `Olá, ${nomePaciente}! Tudo bem? Passando para confirmar sua sessão na DA Fisioterapia no dia ${formatarDataBr(chaveData)} às ${hora}.`;
  return `https://wa.me/${digitos}?text=${encodeURIComponent(msg)}`;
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
  if (!anoParte || !mesParte || !diaParte) {
    return chaveIso;
  }
  return new Date(anoParte, mesParte - 1, diaParte).toLocaleDateString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function obterStatusExibicao(
  statusBanco: StatusAtendimento,
  dataHoraIso: string,
  agoraMs: number,
): StatusExibicaoAgenda {
  if (statusBanco === 'cancelado') return 'cancelado';
  if (statusBanco === 'faltou') return 'faltou';
  if (statusBanco === 'realizado') {
    const horarioSessaoMs = new Date(dataHoraIso).getTime();
    return horarioSessaoMs <= agoraMs ? 'realizado' : 'agendado';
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
  return 'badge badge-agendado';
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
}: AgendaViewProps) {
  const hoje = new Date();
  const chaveHoje = chaveDataLocal(hoje);

  const [isMobile, setIsMobile] = useState<boolean>(() => verificarTelaMobile());
  const [modoAtivo, setModoAtivo] = useState<ModoPrincipal>('checar');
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

  const [reagendandoItem, setReagendandoItem] =
    useState<AtendimentoAgenda | null>(null);
  const [novaDataReagendamento, setNovaDataReagendamento] =
    useState<string>('');
  const [novaHoraReagendamento, setNovaHoraReagendamento] =
    useState<number>(13);

  const [evolucaoAbertaId, setEvolucaoAbertaId] = useState<string | null>(null);
  const [textoEvolucao, setTextoEvolucao] = useState<string>('');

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
    const intervalo = window.setInterval(() => {
      setAgoraMs(Date.now());
    }, 30000);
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
        const alvoNormalizado = normalizarTexto(nomePacienteLogado);
        const filtrados = alvoNormalizado
          ? listaAtendimentos.filter((item) =>
              normalizarTexto(item.paciente_nome).includes(alvoNormalizado),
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
        }
      }
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao carregar a agenda.',
      );
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregarAgenda();
  }, [ano, mes, somenteLeituraPaciente, nomePacienteLogado]);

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
    setMensagemSucesso(null);
    setSnapshotDesfazer(null);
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
      setErro(
        err instanceof Error ? err.message : 'Erro ao bloquear horário.',
      );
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
      setErro(
        err instanceof Error ? err.message : 'Erro ao liberar horário.',
      );
    } finally {
      setSalvando(false);
    }
  }

  async function handleSolicitarHorarioWhatsApp(horaVaga: number) {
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
        paciente_id: null,
        paciente_nome: nomeSolicitante,
        data_hora: iso,
      });

      const texto = `Olá! Sou ${nomeSolicitante} e gostaria de solicitar permissão para agendar o horário vago de ${formatarHoraCheia(horaVaga)} no dia ${formatarDataBr(diaSelecionado)} na DA Fisioterapia.`;
      const url = `https://wa.me/${WHATSAPP_CLINICA_DDI}?text=${encodeURIComponent(texto)}`;
      window.open(url, '_blank', 'noopener,noreferrer');

      setMensagemSucesso(
        `Solicitação enviada para ${formatarHoraCheia(horaVaga)} em ${formatarDataBr(diaSelecionado)}. Aguarde a confirmação no WhatsApp.`,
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
    for (let i = 0; i < inicioSemana; i++) {
      celulas.push({ chave: null, dia: null });
    }
    for (let dia = 1; dia <= totalDias; dia++) {
      const dataObj = new Date(ano, mes, dia);
      celulas.push({ chave: chaveDataLocal(dataObj), dia });
    }
    return celulas;
  }, [ano, mes]);

  const diasComAtendimentoOrdenados = useMemo(() => {
    return Array.from(atendimentosPorDia.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    );
  }, [atendimentosPorDia]);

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
        tipo_atendimento: paciente.tipo_atendimento,
        status: 'realizado',
        valor: paciente.valor_sessao,
        pago: jaPago,
        data_pagamento: jaPago ? hojeIso : null,
        observacoes: jaPago ? 'Sessão paga' : null,
      });

      const statusInicialExibicao = obterStatusExibicao(
        'realizado',
        dataHoraLocal.toISOString(),
        Date.now(),
      );
      const nomeFormatado = formatarNomeMaiusculo(paciente.nome_completo);

      setDiaSelecionado(dataAgendamento);
      setMensagemSucesso(
        `Sessão agendada para ${nomeFormatado} às ${formatarHoraCheia(horaCheia)} (${formatarStatusExibicao(statusInicialExibicao).toLowerCase()}${
          jaPago ? ', paga' : ''
        }).`,
      );
      await carregarAgenda();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao agendar atendimento.',
      );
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
      setErro(
        err instanceof Error ? err.message : 'Erro ao reagendar atendimento.',
      );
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

      await reagendarAtendimento(
        item.id,
        proximo.toISOString(),
        item.observacoes,
      );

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
      setErro(
        err instanceof Error ? err.message : 'Erro ao mover atendimento.',
      );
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
      setErro(
        err instanceof Error ? err.message : 'Erro ao concluir atendimento.',
      );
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

      const evolucaoLimpa = textoEvolucao.trim() || null;
      await reagendarAtendimento(item.id, item.data_hora, evolucaoLimpa);

      setEvolucaoAbertaId(null);
      setMensagemSucesso(
        `Evolução salva para ${formatarNomeMaiusculo(item.paciente_nome)}.`,
      );
      await carregarAgenda();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao salvar evolução.',
      );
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

      if (reagendandoItem?.id === item.id) {
        setReagendandoItem(null);
      }
      if (evolucaoAbertaId === item.id) {
        setEvolucaoAbertaId(null);
      }
      setMensagemSucesso(
        `Atendimento de ${nomeFormatado} marcado como cancelado.`,
      );
      await carregarAgenda();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao cancelar atendimento.',
      );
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
      setMensagemSucesso(`Desfeito: ${snapshotDesfazer.descricao}.`);
      setSnapshotDesfazer(null);
      await carregarAgenda();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao desfazer ação.',
      );
    } finally {
      setSalvando(false);
    }
  }

  const tituloMes = new Date(ano, mes, 1).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });

  const atendimentosDoDiaSelecionado =
    atendimentosPorDia.get(diaSelecionado) ?? [];
  const bloqueiosDoDiaSelecionado = bloqueiosPorDia.get(diaSelecionado) ?? [];

  const espacoAureoBase = Math.round(10 * PHI);
  const larguraCentralAureaPct = `${(100 / PHI).toFixed(1)}%`;

  const tituloSecao = somenteLeituraPaciente
    ? 'Minha Agenda'
    : modoAtivo === 'checar'
      ? 'Checar Agenda'
      : modoAtivo === 'calendario'
        ? 'Calendário'
        : 'Agendar Sessão';

  return (
    <section>
      <h2>{tituloSecao}</h2>

      <div className="card" style={{ marginBottom: `${espacoAureoBase}px` }}>
        <div
          className="actions-group"
          style={
            isMobile
              ? {
                  display: 'grid',
                  gridTemplateColumns: somenteLeituraPaciente
                    ? 'repeat(2, 1fr)'
                    : 'repeat(3, 1fr)',
                  gap: '8px',
                }
              : undefined
          }
        >
          <button
            type="button"
            className={`btn ${modoAtivo === 'checar' ? 'btn-primary' : ''}`}
            style={isMobile ? { width: '100%', margin: 0 } : undefined}
            onClick={() => setModoAtivo('checar')}
            disabled={modoAtivo === 'checar'}
          >
            Checar
          </button>
          <button
            type="button"
            className={`btn ${modoAtivo === 'calendario' ? 'btn-primary' : ''}`}
            style={isMobile ? { width: '100%', margin: 0 } : undefined}
            onClick={() => setModoAtivo('calendario')}
            disabled={modoAtivo === 'calendario'}
          >
            Calendário
          </button>
          {!somenteLeituraPaciente && (
            <button
              type="button"
              className={`btn ${modoAtivo === 'agendar' ? 'btn-primary' : ''}`}
              style={isMobile ? { width: '100%', margin: 0 } : undefined}
              onClick={() => setModoAtivo('agendar')}
              disabled={modoAtivo === 'agendar'}
            >
              Agendar
            </button>
          )}
        </div>
      </div>

      {mensagemSucesso && (
        <div
          className="alert-success"
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <span>{mensagemSucesso}</span>
          {!somenteLeituraPaciente && snapshotDesfazer && (
            <button
              type="button"
              className="btn"
              disabled={salvando}
              onClick={() => void handleDesfazerUltimaAcao()}
            >
              ↩️ Desfazer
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
          {!somenteLeituraPaciente && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isMobile
                  ? 'repeat(2, minmax(0, 1fr))'
                  : 'repeat(4, minmax(0, 1fr))',
                gap: '10px',
                marginBottom: '12px',
              }}
            >
              <div className="card" style={{ margin: 0, padding: '12px' }}>
                <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                  Realizadas
                </div>
                <strong style={{ fontSize: '1.15rem' }}>
                  {resumoDia.realizadas}
                </strong>
              </div>
              <div className="card" style={{ margin: 0, padding: '12px' }}>
                <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                  A realizar
                </div>
                <strong style={{ fontSize: '1.15rem' }}>
                  {resumoDia.aRealizar}
                </strong>
              </div>
              <div className="card" style={{ margin: 0, padding: '12px' }}>
                <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                  Canceladas
                </div>
                <strong style={{ fontSize: '1.15rem' }}>
                  {resumoDia.canceladas}
                </strong>
              </div>
              <div className="card" style={{ margin: 0, padding: '12px' }}>
                <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                  Previsto do dia
                </div>
                <strong style={{ fontSize: '1.15rem' }}>
                  {formatarMoedaBr(resumoDia.previsto)}
                </strong>
              </div>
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

              <div className="actions-group" style={{ marginTop: '14px' }}>
                <button
                  type="submit"
                  className="btn btn-primary"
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

          <div className="card">
            <div className="agenda-toolbar">
              <h3>Atendimentos em {formatarDataBr(diaSelecionado)}</h3>
              <div className="actions-group">
                <label htmlFor="checar-data" className="sr-only">
                  Escolher data para checar
                </label>
                <input
                  id="checar-data"
                  type="date"
                  value={diaSelecionado}
                  onChange={(e) => {
                    if (e.target.value) {
                      setDiaSelecionado(e.target.value);
                      setDataAgendamento(e.target.value);
                      setReagendandoItem(null);
                      setEvolucaoAbertaId(null);
                    }
                  }}
                  style={{ width: isMobile ? '100%' : 'auto' }}
                />
                <button
                  type="button"
                  className="btn"
                  style={isMobile ? { width: '100%' } : undefined}
                  onClick={() => setModoAtivo('calendario')}
                >
                  Ver Calendário
                </button>
              </div>
            </div>

            {bloqueiosDoDiaSelecionado.length > 0 && (
              <div
                className="alert-error"
                role="note"
                style={{ marginBottom: '12px' }}
              >
                Bloqueio/Feriado neste dia:{' '}
                {bloqueiosDoDiaSelecionado
                  .map((b) => formatarHoraDataIso(b.data_hora))
                  .join(', ')}
              </div>
            )}

            {!somenteLeituraPaciente && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--bg, #f8fafc)',
                  border: '1px solid var(--border, #e2e8f0)',
                  marginBottom: '12px',
                }}
              >
                <strong style={{ display: 'block', marginBottom: '8px' }}>
                  Fechar / Abrir Horário (Almoço ou Compromisso)
                </strong>
                <div className="actions-group">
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

                {bloqueiosDoDiaSelecionado.length > 0 && (
                  <div
                    className="actions-group"
                    style={{ marginTop: '10px', flexWrap: 'wrap' }}
                  >
                    {bloqueiosDoDiaSelecionado.map((blq) => (
                      <button
                        key={blq.id}
                        type="button"
                        className="btn"
                        disabled={salvando}
                        onClick={() => void handleDesbloquearHorario(blq)}
                      >
                        Liberar {formatarHoraDataIso(blq.data_hora)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {!somenteLeituraPaciente && !carregando && proximoAtendimentoDia && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--bg, #f8fafc)',
                  border: '1px solid var(--border, #e2e8f0)',
                  marginBottom: '12px',
                  textAlign: isMobile ? 'center' : 'left',
                }}
              >
                <span
                  style={{
                    display: 'block',
                    fontSize: '0.78rem',
                    color: 'var(--muted, #64748b)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  Próximo atendimento do dia
                </span>
                <strong style={{ fontSize: '0.98rem' }}>
                  {formatarHoraDataIso(proximoAtendimentoDia.data_hora)} —{' '}
                  {formatarNomeMaiusculo(proximoAtendimentoDia.paciente_nome)}
                </strong>
              </div>
            )}

            {somenteLeituraPaciente ? (
              <div>
                <h4 style={{ marginTop: 0 }}>Horários Vagos</h4>
                {carregando ? (
                  <p>Carregando horários vagos...</p>
                ) : horariosVagosDia.length === 0 ? (
                  <p>Nenhum horário vago neste dia.</p>
                ) : (
                  <ul className="day-list">
                    {horariosVagosDia.map((horaVaga) => (
                      <li
                        key={horaVaga}
                        className="day-list-item"
                        style={{
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '8px',
                        }}
                      >
                        <div className="day-list-info">
                          <strong>{formatarHoraCheia(horaVaga)}</strong>
                          <span className="badge badge-pago">Vago</span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={salvando}
                          onClick={() =>
                            void handleSolicitarHorarioWhatsApp(horaVaga)
                          }
                        >
                          Solicitar via WhatsApp
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : carregando ? (
              <p>Carregando atendimentos...</p>
            ) : atendimentosDoDiaSelecionado.length === 0 ? (
              <p>Nenhum atendimento neste dia.</p>
            ) : (
              <ul className="day-list">
                {atendimentosDoDiaSelecionado.map((item) => {
                  const statusExibicao = obterStatusExibicao(
                    item.status,
                    item.data_hora,
                    agoraMs,
                  );
                  const evolucaoAberta = evolucaoAbertaId === item.id;
                  const nomeFormatado = formatarNomeMaiusculo(item.paciente_nome);
                  const linkZap = montarLinkWhatsAppPaciente(
                    item.paciente_telefone,
                    nomeFormatado,
                    diaSelecionado,
                    item.data_hora,
                  );

                  return (
                    <li
                      key={item.id}
                      className="day-list-item"
                      style={{
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        gap: '10px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '8px',
                        }}
                      >
                        <div className="day-list-info">
                          <strong>{formatarHoraDataIso(item.data_hora)}</strong>
                          <span>{nomeFormatado}</span>
                          <span className={classeBadgeStatus(statusExibicao)}>
                            {formatarStatusExibicao(statusExibicao)}
                          </span>
                          <span
                            className={`badge ${
                              item.pago ? 'badge-pago' : 'badge-pendente'
                            }`}
                          >
                            {item.pago ? 'Pago' : 'A Receber'}
                          </span>
                        </div>

                        {statusExibicao !== 'cancelado' && (
                          <div className="actions-group">
                            {statusExibicao !== 'realizado' && (
                              <button
                                type="button"
                                className="btn btn-success"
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
                              disabled={salvando}
                              onClick={() =>
                                void handleReagendarMaisUmDia(item)
                              }
                            >
                              +1 dia
                            </button>
                            {linkZap && (
                              <a
                                href={linkZap}
                                target="_blank"
                                rel="noreferrer"
                                className="btn"
                                style={{ textDecoration: 'none' }}
                              >
                                WhatsApp
                              </a>
                            )}
                            <button
                              type="button"
                              className="btn"
                              onClick={() => alternarEvolucao(item)}
                            >
                              {evolucaoAberta ? 'Fechar Evolução' : 'Evolução'}
                            </button>
                            <button
                              type="button"
                              className="btn"
                              onClick={() => iniciarReagendamento(item)}
                            >
                              Reagendar
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger"
                              onClick={() => handleCancelarAtendimento(item)}
                            >
                              Cancelar
                            </button>
                          </div>
                        )}
                      </div>

                      {item.observacoes && !evolucaoAberta && (
                        <div
                          style={{
                            padding: '8px 10px',
                            borderRadius: '8px',
                            backgroundColor: 'var(--bg, #f8fafc)',
                            fontSize: '0.88rem',
                            lineHeight: 1.45,
                            whiteSpace: 'pre-line',
                          }}
                        >
                          <strong>Evolução:</strong> {item.observacoes}
                        </div>
                      )}

                      {evolucaoAberta && (
                        <div
                          style={{
                            paddingTop: '8px',
                            borderTop: '1px solid var(--border, #e2e8f0)',
                          }}
                        >
                          <label
                            htmlFor={`evolucao-${item.id}`}
                            style={{
                              display: 'block',
                              fontSize: '0.86rem',
                              fontWeight: 600,
                              marginBottom: '6px',
                            }}
                          >
                            Evolução do atendimento
                          </label>
                          <textarea
                            id={`evolucao-${item.id}`}
                            rows={3}
                            value={textoEvolucao}
                            onChange={(e) => setTextoEvolucao(e.target.value)}
                            placeholder="Descreva o que foi feito na sessão de hoje..."
                            style={{ width: '100%' }}
                          />
                          <div
                            className="actions-group"
                            style={{ marginTop: '8px' }}
                          >
                            <button
                              type="button"
                              className="btn btn-primary"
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
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}

      {modoAtivo === 'calendario' && (
        <div className="card">
          <div className="agenda-toolbar">
            <div className="agenda-nav">
              <button
                type="button"
                className="btn"
                onClick={() => mudarMes(-1)}
              >
                Mês Anterior
              </button>
              <strong className="agenda-month-title">{tituloMes}</strong>
              <button
                type="button"
                className="btn"
                onClick={() => mudarMes(1)}
              >
                Próximo Mês
              </button>
            </div>

            <div
              className="actions-group"
              style={
                isMobile
                  ? {
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '8px',
                      width: '100%',
                    }
                  : undefined
              }
            >
              <button
                type="button"
                className={`btn ${
                  subModoCalendario === 'grade' ? 'btn-primary' : ''
                }`}
                style={isMobile ? { width: '100%', margin: 0 } : undefined}
                onClick={() => setSubModoCalendario('grade')}
                disabled={subModoCalendario === 'grade'}
              >
                Grade
              </button>
              <button
                type="button"
                className={`btn ${
                  subModoCalendario === 'lista' ? 'btn-primary' : ''
                }`}
                style={isMobile ? { width: '100%', margin: 0 } : undefined}
                onClick={() => setSubModoCalendario('lista')}
                disabled={subModoCalendario === 'lista'}
              >
                Lista do Mês
              </button>
            </div>
          </div>

          {carregando ? (
            <p>Carregando calendário...</p>
          ) : subModoCalendario === 'grade' ? (
            <div
              className="calendar-grid"
              style={
                isMobile
                  ? {
                      gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                      gap: '4px',
                    }
                  : undefined
              }
            >
              {DIAS_SEMANA.map((diaSemana) => (
                <div
                  key={diaSemana}
                  className="calendar-weekday"
                  style={
                    isMobile
                      ? { fontSize: '0.72rem', padding: '4px 0', minWidth: 0 }
                      : undefined
                  }
                >
                  {isMobile ? diaSemana.slice(0, 3) : diaSemana}
                </div>
              ))}

              {celulasGrade.map((celula, idx) => {
                if (!celula.chave || !celula.dia) {
                  return <div key={`vazio-${idx}`} style={{ minWidth: 0 }} />;
                }

                const itensDia = atendimentosPorDia.get(celula.chave) ?? [];
                const selecionada = celula.chave === diaSelecionado;
                const ehHoje = celula.chave === chaveHoje;

                return (
                  <div
                    key={celula.chave}
                    onClick={() => {
                      setDiaSelecionado(celula.chave!);
                      setDataAgendamento(celula.chave!);
                      setReagendandoItem(null);
                      setEvolucaoAbertaId(null);
                      setModoAtivo('checar');
                    }}
                    className={`calendar-cell ${
                      selecionada ? 'selected' : ''
                    } ${ehHoje ? 'today' : ''}`}
                    style={
                      isMobile
                        ? {
                            minWidth: 0,
                            overflow: 'hidden',
                            padding: '4px 3px',
                            minHeight: '64px',
                          }
                        : undefined
                    }
                  >
                    <div>
                      <span
                        className="calendar-day-num"
                        style={isMobile ? { fontSize: '0.78rem' } : undefined}
                      >
                        {celula.dia}
                      </span>
                    </div>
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
                        <div
                          key={item.id}
                          className={`calendar-item ${
                            jaRealizado ? 'atendido' : ''
                          }`}
                          style={
                            isMobile
                              ? {
                                  fontSize: '0.62rem',
                                  lineHeight: 1.2,
                                  padding: '2px 3px',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  maxWidth: '100%',
                                }
                              : undefined
                          }
                          title={`${formatarHoraDataIso(item.data_hora)} — ${nomeFormatado} (${formatarStatusExibicao(statusExibicao)})`}
                        >
                          {isMobile
                            ? rotuloMobile
                            : `${jaRealizado ? '✓ ' : ''}${formatarHoraDataIso(item.data_hora)} — ${nomeFormatado}`}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ) : diasComAtendimentoOrdenados.length === 0 ? (
            <p>Nenhum atendimento registrado neste mês.</p>
          ) : (
            <div>
              {diasComAtendimentoOrdenados.map(([chave, itens]) => (
                <div key={chave} style={{ marginBottom: '14px' }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '8px',
                    }}
                  >
                    <h4 style={{ margin: 0 }}>{formatarDataBr(chave)}</h4>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setDiaSelecionado(chave);
                        setDataAgendamento(chave);
                        setReagendandoItem(null);
                        setEvolucaoAbertaId(null);
                        setModoAtivo('checar');
                      }}
                    >
                      Checar Dia
                    </button>
                  </div>
                  <ul className="day-list">
                    {itens.map((item) => {
                      const statusExibicao = obterStatusExibicao(
                        item.status,
                        item.data_hora,
                        agoraMs,
                      );
                      return (
                        <li key={item.id} className="day-list-item">
                          <div className="day-list-info">
                            <strong>{formatarHoraDataIso(item.data_hora)}</strong>
                            <span>
                              {formatarNomeMaiusculo(item.paciente_nome)}
                            </span>
                            <span
                              className={classeBadgeStatus(statusExibicao)}
                            >
                              {formatarStatusExibicao(statusExibicao)}
                            </span>
                            {!somenteLeituraPaciente && (
                              <span
                                className={`badge ${
                                  item.pago ? 'badge-pago' : 'badge-pendente'
                                }`}
                              >
                                {item.pago ? 'Pago' : 'A Receber'}
                              </span>
                            )}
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
          <h3 style={{ textAlign: isMobile ? 'center' : 'left' }}>
            Novo Agendamento
          </h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="agenda-paciente">Paciente</label>
              <select
                id="agenda-paciente"
                value={pacienteId}
                onChange={(e) => setPacienteId(e.target.value)}
              >
                {pacientes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatarNomeMaiusculo(p.nome_completo)} (
                    {p.tipo_atendimento === 'domiciliar'
                      ? 'Domiciliar'
                      : 'Clínica'}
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
                  setDataAgendamento(e.target.value);
                  if (e.target.value) {
                    setDiaSelecionado(e.target.value);
                  }
                }}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="agenda-hora">Horário</label>
              <select
                id="agenda-hora"
                value={horaCheia}
                onChange={(e) => setHoraCheia(Number(e.target.value))}
              >
                {HORAS_CHEIAS.map((h) => (
                  <option key={h} value={h}>
                    {formatarHoraCheia(h)}
                  </option>
                ))}
              </select>
            </div>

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

          <div
            className="actions-group"
            style={{
              marginTop: `${espacoAureoBase}px`,
              justifyContent: isMobile ? 'center' : 'space-between',
            }}
          >
            <button
              type="submit"
              className="btn btn-primary"
              style={
                isMobile ? { width: larguraCentralAureaPct } : undefined
              }
              disabled={salvando || pacientes.length === 0}
            >
              {salvando ? 'Salvando...' : 'Agendar Sessão'}
            </button>
            <button
              type="button"
              className="btn"
              style={
                isMobile ? { width: larguraCentralAureaPct } : undefined
              }
              onClick={() => setModoAtivo('checar')}
            >
              Ir para Checar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}