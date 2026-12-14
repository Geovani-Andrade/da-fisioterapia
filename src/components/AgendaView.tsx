import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  atualizarStatusAtendimento,
  listarAtendimentosMes,
  listarResumoFinanceiroPacientes,
  registrarAtendimento,
  type AtendimentoAgenda,
} from '../services/clinicaService';
import type {
  ResumoFinanceiroPaciente,
  StatusAtendimento,
} from '../types/clinica';

type ModoVisualizacao = 'grade' | 'lista';

const HORAS_CHEIAS = Array.from({ length: 14 }, (_, i) => i + 7); // 07:00 às 20:00
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function formatarHoraCheia(hora: number): string {
  return `${String(hora).padStart(2, '0')}:00`;
}

function formatarIntervalo50Min(dataIso: string): string {
  const inicio = new Date(dataIso);
  const fim = new Date(inicio.getTime() + 50 * 60 * 1000);
  const horaInicio = inicio.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const horaFim = fim.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${horaInicio}–${horaFim}`;
}

function chaveDataLocal(date: Date): string {
  const ano = date.getFullYear();
  const mes = String(date.getMonth() + 1).padStart(2, '0');
  const dia = String(date.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function dataInputPadrao(ano: number, mesIndexZero: number): string {
  const hoje = new Date();
  if (hoje.getFullYear() === ano && hoje.getMonth() === mesIndexZero) {
    return chaveDataLocal(hoje);
  }
  return `${ano}-${String(mesIndexZero + 1).padStart(2, '0')}-01`;
}

export function AgendaView() {
  const hoje = new Date();
  const [ano, setAno] = useState<number>(hoje.getFullYear());
  const [mes, setMes] = useState<number>(hoje.getMonth());
  const [modo, setModo] = useState<ModoVisualizacao>('grade');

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

  const [carregando, setCarregando] = useState<boolean>(true);
  const [salvando, setSalvando] = useState<boolean>(false);
  const [erro, setErro] = useState<string | null>(null);

  async function carregarAgenda() {
    try {
      setCarregando(true);
      setErro(null);
      const [listaPacientes, listaAtendimentos] = await Promise.all([
        listarResumoFinanceiroPacientes(),
        listarAtendimentosMes(ano, mes),
      ]);
      setPacientes(listaPacientes);
      setAtendimentos(listaAtendimentos);
      if (!pacienteId && listaPacientes.length > 0) {
        setPacienteId(listaPacientes[0].id);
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
    carregarAgenda();
  }, [ano, mes]);

  function mudarMes(delta: number) {
    const novaData = new Date(ano, mes + delta, 1);
    const novoAno = novaData.getFullYear();
    const novoMes = novaData.getMonth();
    const padrao = dataInputPadrao(novoAno, novoMes);
    setAno(novoAno);
    setMes(novoMes);
    setDiaSelecionado(padrao);
    setDataAgendamento(padrao);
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
        status: 'agendado',
        valor: paciente.valor_sessao,
        pago: jaPago,
        data_pagamento: jaPago ? hojeIso : null,
        observacoes: jaPago ? 'Sessão paga' : null,
      });

      setDiaSelecionado(dataAgendamento);
      await carregarAgenda();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao agendar atendimento.',
      );
    } finally {
      setSalvando(false);
    }
  }

  async function handleAlterarStatus(
    id: string,
    novoStatus: StatusAtendimento,
  ) {
    try {
      setErro(null);
      await atualizarStatusAtendimento(id, novoStatus);
      await carregarAgenda();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao atualizar atendimento.',
      );
    }
  }

  const tituloMes = new Date(ano, mes, 1).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });

  const atendimentosDoDiaSelecionado =
    atendimentosPorDia.get(diaSelecionado) ?? [];

  return (
    <section>
      <h2>Agenda / Calendário</h2>

      <div>
        <button type="button" onClick={() => mudarMes(-1)}>
          Mês Anterior
        </button>{' '}
        <strong style={{ textTransform: 'capitalize' }}>{tituloMes}</strong>{' '}
        <button type="button" onClick={() => mudarMes(1)}>
          Próximo Mês
        </button>{' '}
        <button
          type="button"
          onClick={() => setModo('grade')}
          disabled={modo === 'grade'}
        >
          Grade
        </button>{' '}
        <button
          type="button"
          onClick={() => setModo('lista')}
          disabled={modo === 'lista'}
        >
          Lista
        </button>
      </div>

      <form onSubmit={handleAgendar} style={{ marginTop: '1rem' }}>
        <h3>Novo Agendamento (Blocos de 1h • 50 min de sessão)</h3>
        <div>
          <label>
            Paciente:{' '}
            <select
              value={pacienteId}
              onChange={(e) => setPacienteId(e.target.value)}
            >
              {pacientes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome_completo} ({p.tipo_atendimento})
                </option>
              ))}
            </select>
          </label>
        </div>

        <div>
          <label>
            Data:{' '}
            <input
              type="date"
              value={dataAgendamento}
              onChange={(e) => setDataAgendamento(e.target.value)}
              required
            />
          </label>
        </div>

        <div>
          <label>
            Horário de início (hora cheia):{' '}
            <select
              value={horaCheia}
              onChange={(e) => setHoraCheia(Number(e.target.value))}
            >
              {HORAS_CHEIAS.map((h) => (
                <option key={h} value={h}>
                  {formatarHoraCheia(h)} (até {String(h).padStart(2, '0')}:50)
                </option>
              ))}
            </select>
          </label>
        </div>

        <div>
          <label>
            <input
              type="checkbox"
              checked={jaPago}
              onChange={(e) => setJaPago(e.target.checked)}
            />{' '}
            Sessão já paga
          </label>
        </div>

        <button type="submit" disabled={salvando || pacientes.length === 0}>
          {salvando ? 'Agendando...' : 'Agendar Sessão'}
        </button>
      </form>

      {erro && <p role="alert">{erro}</p>}

      {carregando ? (
        <p>Carregando agenda...</p>
      ) : modo === 'grade' ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, 1fr)',
            gap: '0.5rem',
            marginTop: '1rem',
          }}
        >
          {DIAS_SEMANA.map((diaSemana) => (
            <div key={diaSemana}>
              <strong>{diaSemana}</strong>
            </div>
          ))}

          {celulasGrade.map((celula, idx) => {
            if (!celula.chave || !celula.dia) {
              return <div key={`vazio-${idx}`} />;
            }

            const itensDia = atendimentosPorDia.get(celula.chave) ?? [];
            const selecionada = celula.chave === diaSelecionado;

            return (
              <div
                key={celula.chave}
                onClick={() => {
                  setDiaSelecionado(celula.chave!);
                  setDataAgendamento(celula.chave!);
                }}
                style={{
                  border: selecionada ? '2px solid #000' : '1px solid #ccc',
                  padding: '0.4rem',
                  cursor: 'pointer',
                }}
              >
                <div>
                  <strong>{celula.dia}</strong>
                </div>
                {itensDia.map((item) => (
                  <div key={item.id} style={{ fontSize: '0.85rem' }}>
                    <span>
                      {item.status === 'realizado' ? '[Atendido] ' : ''}
                      {formatarIntervalo50Min(item.data_hora)} —{' '}
                      {item.paciente_nome}
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ marginTop: '1rem' }}>
          {diasComAtendimentoOrdenados.length === 0 ? (
            <p>Nenhum atendimento registrado neste mês.</p>
          ) : (
            diasComAtendimentoOrdenados.map(([chave, itens]) => (
              <div key={chave} style={{ marginBottom: '1rem' }}>
                <h4>{chave}</h4>
                <ul>
                  {itens.map((item) => (
                    <li key={item.id}>
                      <strong>
                        {item.status === 'realizado' ? '✓ Atendido — ' : ''}
                        {formatarIntervalo50Min(item.data_hora)}
                      </strong>{' '}
                      {item.paciente_nome} ({item.status}
                      {item.pago ? ', pago' : ', a receber'})
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      )}

      <div style={{ marginTop: '1.5rem' }}>
        <h3>Atendimentos em {diaSelecionado}</h3>
        {atendimentosDoDiaSelecionado.length === 0 ? (
          <p>Nenhum atendimento neste dia.</p>
        ) : (
          <ul>
            {atendimentosDoDiaSelecionado.map((item) => (
              <li key={item.id}>
                <span>
                  {item.status === 'realizado' ? '[Atendido] ' : ''}
                  {formatarIntervalo50Min(item.data_hora)} —{' '}
                  <strong>{item.paciente_nome}</strong> ({item.status} •{' '}
                  {item.pago ? 'Pago' : 'A Receber'})
                </span>{' '}
                {item.status !== 'realizado' && item.status !== 'cancelado' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleAlterarStatus(item.id, 'realizado')}
                    >
                      Marcar Atendido
                    </button>{' '}
                    <button
                      type="button"
                      onClick={() => handleAlterarStatus(item.id, 'cancelado')}
                    >
                      Cancelar
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}