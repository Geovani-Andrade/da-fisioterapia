import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  atualizarStatusAtendimento,
  listarAtendimentosMes,
  listarResumoFinanceiroPacientes,
  reagendarAtendimento,
  registrarAtendimento,
  type AtendimentoAgenda,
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

const HORAS_CHEIAS = Array.from({ length: 14 }, (_, i) => i + 7); // 07:00 às 20:00
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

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

function chaveDataLocal(date: Date): string {
  const ano = date.getFullYear();
  const mes = String(date.getMonth() + 1).padStart(2, '0');
  const dia = String(date.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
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

  const [modoAtivo, setModoAtivo] = useState<ModoPrincipal>(
    somenteLeituraPaciente ? 'calendario' : 'agendar',
  );
  const [ano, setAno] = useState<number>(hoje.getFullYear());
  const [mes, setMes] = useState<number>(hoje.getMonth());
  const [subModoCalendario, setSubModoCalendario] =
    useState<SubModoCalendario>('grade');
  const [agoraMs, setAgoraMs] = useState<number>(() => Date.now());

  const [pacientes, setPacientes] = useState<ResumoFinanceiroPaciente[]>([]);
  const [atendimentos, setAtendimentos] = useState<AtendimentoAgenda[]>([]);
  const [diaSelecionado, setDiaSelecionado] = useState<string>(() =>
    dataInputPadrao(hoje.getFullYear(), hoje.getMonth()),
  );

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

  const [carregando, setCarregando] = useState<boolean>(true);
  const [salvando, setSalvando] = useState<boolean>(false);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagemSucesso, setMensagemSucesso] = useState<string | null>(null);

  useEffect(() => {
    if (somenteLeituraPaciente && modoAtivo === 'agendar') {
      setModoAtivo('calendario');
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

      const listaAtendimentos = await listarAtendimentosMes(ano, mes);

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
    setMensagemSucesso(null);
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

  async function handleCancelarAtendimento(item: AtendimentoAgenda) {
    if (somenteLeituraPaciente) return;
    try {
      setErro(null);
      setMensagemSucesso(null);
      await atualizarStatusAtendimento(item.id, 'cancelado');
      if (reagendandoItem?.id === item.id) {
        setReagendandoItem(null);
      }
      setMensagemSucesso(
        `Atendimento de ${formatarNomeMaiusculo(item.paciente_nome)} marcado como cancelado.`,
      );
      await carregarAgenda();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao cancelar atendimento.',
      );
    }
  }

  const tituloMes = new Date(ano, mes, 1).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });

  const atendimentosDoDiaSelecionado =
    atendimentosPorDia.get(diaSelecionado) ?? [];

  const tituloSecao = somenteLeituraPaciente
    ? 'Minha Agenda'
    : modoAtivo === 'agendar'
      ? 'Agendar Sessão'
      : modoAtivo === 'checar'
        ? 'Checar Agenda'
        : 'Calendário';

  return (
    <section>
      <h2>{tituloSecao}</h2>

      <div className="card" style={{ marginBottom: '16px' }}>
        <div className="actions-group">
          {!somenteLeituraPaciente && (
            <button
              type="button"
              className={`btn ${modoAtivo === 'agendar' ? 'btn-primary' : ''}`}
              onClick={() => setModoAtivo('agendar')}
              disabled={modoAtivo === 'agendar'}
            >
              Agendar
            </button>
          )}
          <button
            type="button"
            className={`btn ${modoAtivo === 'checar' ? 'btn-primary' : ''}`}
            onClick={() => setModoAtivo('checar')}
            disabled={modoAtivo === 'checar'}
          >
            Checar
          </button>
          <button
            type="button"
            className={`btn ${modoAtivo === 'calendario' ? 'btn-primary' : ''}`}
            onClick={() => setModoAtivo('calendario')}
            disabled={modoAtivo === 'calendario'}
          >
            Calendário
          </button>
        </div>
      </div>

      {mensagemSucesso && (
        <div className="alert-success" role="status">
          {mensagemSucesso}
        </div>
      )}
      {erro && (
        <div className="alert-error" role="alert">
          {erro}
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
            style={{ marginTop: '16px', justifyContent: 'space-between' }}
          >
            <button
              type="submit"
              className="btn btn-primary"
              disabled={salvando || pacientes.length === 0}
            >
              {salvando ? 'Salvando...' : 'Agendar Sessão'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setModoAtivo('checar')}
            >
              Ir para Checar
            </button>
          </div>
        </form>
      )}

      {modoAtivo === 'checar' && (
        <>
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
                    }
                  }}
                  style={{ width: 'auto' }}
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => setModoAtivo('calendario')}
                >
                  Ver Calendário
                </button>
              </div>
            </div>

            {carregando ? (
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

                  return (
                    <li key={item.id} className="day-list-item">
                      <div className="day-list-info">
                        <strong>{formatarHoraDataIso(item.data_hora)}</strong>
                        <span>{formatarNomeMaiusculo(item.paciente_nome)}</span>
                        <span className={classeBadgeStatus(statusExibicao)}>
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

                      {!somenteLeituraPaciente &&
                        statusExibicao !== 'cancelado' && (
                          <div className="actions-group">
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

            <div className="actions-group">
              <button
                type="button"
                className={`btn ${
                  subModoCalendario === 'grade' ? 'btn-primary' : ''
                }`}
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
            <div className="calendar-grid">
              {DIAS_SEMANA.map((diaSemana) => (
                <div key={diaSemana} className="calendar-weekday">
                  {diaSemana}
                </div>
              ))}

              {celulasGrade.map((celula, idx) => {
                if (!celula.chave || !celula.dia) {
                  return <div key={`vazio-${idx}`} />;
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
                      setModoAtivo('checar');
                    }}
                    className={`calendar-cell ${
                      selecionada ? 'selected' : ''
                    } ${ehHoje ? 'today' : ''}`}
                  >
                    <div>
                      <span className="calendar-day-num">{celula.dia}</span>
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
                      return (
                        <div
                          key={item.id}
                          className={`calendar-item ${
                            jaRealizado ? 'atendido' : ''
                          }`}
                          title={`${formatarHoraDataIso(item.data_hora)} — ${nomeFormatado} (${formatarStatusExibicao(statusExibicao)})`}
                        >
                          {jaRealizado ? '✓ ' : ''}
                          {formatarHoraDataIso(item.data_hora)} — {nomeFormatado}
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
    </section>
  );
}