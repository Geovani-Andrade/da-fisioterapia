import { useEffect, useState, type FormEvent } from 'react';
import {
  cadastrarPaciente,
  listarResumoFinanceiroPacientes,
  quitarProximaSessaoPendente,
  registrarAtendimento,
} from '../services/clinicaService';
import type {
  ResumoFinanceiroPaciente,
  TipoAtendimento,
} from '../types/clinica';

type ModoPacientesView = 'cadastro' | 'financeiro' | 'todos';

interface PacientesViewProps {
  modo?: ModoPacientesView;
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function PacientesView({ modo = 'todos' }: PacientesViewProps) {
  const [pacientes, setPacientes] = useState<ResumoFinanceiroPaciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagemSucesso, setMensagemSucesso] = useState<string | null>(null);

  const [nomeCompleto, setNomeCompleto] = useState('');
  const [telefone, setTelefone] = useState('');
  const [tipoAtendimento, setTipoAtendimento] =
    useState<TipoAtendimento>('clinica');
  const [endereco, setEndereco] = useState('');
  const [valorSessao, setValorSessao] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function carregarDados() {
    try {
      setCarregando(true);
      setErro(null);
      const lista = await listarResumoFinanceiroPacientes();
      setPacientes(lista);
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao carregar pacientes.',
      );
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    carregarDados();
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    const valorNumerico = Number(valorSessao.replace(',', '.'));
    if (
      !nomeCompleto.trim() ||
      Number.isNaN(valorNumerico) ||
      valorNumerico < 0
    ) {
      setErro('Informe o nome completo e um valor de sessão válido.');
      return;
    }

    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);

      await cadastrarPaciente({
        nome_completo: nomeCompleto.trim(),
        telefone: telefone.trim() || null,
        tipo_atendimento: tipoAtendimento,
        endereco:
          tipoAtendimento === 'domiciliar' ? endereco.trim() || null : null,
        valor_sessao: valorNumerico,
        ativo: true,
        observacoes: observacoes.trim() || null,
      });

      setNomeCompleto('');
      setTelefone('');
      setEndereco('');
      setValorSessao('');
      setObservacoes('');
      setMensagemSucesso('Paciente cadastrado com sucesso.');

      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao cadastrar paciente.',
      );
    } finally {
      setSalvando(false);
    }
  }

  async function handleSessaoAReceber(paciente: ResumoFinanceiroPaciente) {
    try {
      setErro(null);
      const agoraIso = new Date().toISOString();

      await registrarAtendimento({
        paciente_id: paciente.id,
        data_hora: agoraIso,
        duracao_minutos: 50,
        tipo_atendimento: paciente.tipo_atendimento,
        status: 'realizado',
        valor: paciente.valor_sessao,
        pago: false,
        data_pagamento: null,
        observacoes: null,
      });

      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao lançar sessão a receber.',
      );
    }
  }

  async function handleSessaoPaga(paciente: ResumoFinanceiroPaciente) {
    try {
      setErro(null);
      await quitarProximaSessaoPendente(paciente);
      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao registrar sessão paga.',
      );
    }
  }

  const mostrarCadastro = modo === 'cadastro' || modo === 'todos';
  const mostrarFinanceiro = modo === 'financeiro' || modo === 'todos';

  return (
    <section>
      <h2>
        {modo === 'cadastro'
          ? 'Cadastro de Pacientes'
          : modo === 'financeiro'
            ? 'Controle / Resumo Financeiro'
            : 'Pacientes e Resumo Financeiro'}
      </h2>

      {mostrarCadastro && (
        <form onSubmit={handleSubmit}>
          <div>
            <label>
              Nome completo:
              <input
                type="text"
                value={nomeCompleto}
                onChange={(e) => setNomeCompleto(e.target.value)}
                required
              />
            </label>
          </div>

          <div>
            <label>
              Telefone:
              <input
                type="text"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
              />
            </label>
          </div>

          <div>
            <label>
              Tipo de atendimento:
              <select
                value={tipoAtendimento}
                onChange={(e) =>
                  setTipoAtendimento(e.target.value as TipoAtendimento)
                }
              >
                <option value="clinica">Clínica</option>
                <option value="domiciliar">Domiciliar</option>
              </select>
            </label>
          </div>

          {tipoAtendimento === 'domiciliar' && (
            <div>
              <label>
                Endereço:
                <input
                  type="text"
                  value={endereco}
                  onChange={(e) => setEndereco(e.target.value)}
                />
              </label>
            </div>
          )}

          <div>
            <label>
              Valor da sessão (R$):
              <input
                type="text"
                value={valorSessao}
                onChange={(e) => setValorSessao(e.target.value)}
                placeholder="Ex.: 120 ou 120,00"
                required
              />
            </label>
          </div>

          <div>
            <label>
              Observações:
              <input
                type="text"
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
              />
            </label>
          </div>

          <button type="submit" disabled={salvando}>
            {salvando ? 'Salvando...' : 'Cadastrar Paciente'}
          </button>
        </form>
      )}

      {mensagemSucesso && <p>{mensagemSucesso}</p>}
      {erro && <p role="alert">{erro}</p>}

      {mostrarFinanceiro &&
        (carregando ? (
          <p>Carregando pacientes...</p>
        ) : pacientes.length === 0 ? (
          <p>Nenhum paciente cadastrado ainda.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Paciente</th>
                <th>Tipo</th>
                <th>Valor Sessão</th>
                <th>Realizadas</th>
                <th>Sessões Pagas</th>
                <th>A Receber (Qtd)</th>
                <th>Valor a Receber</th>
                <th>Valor Recebido</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {pacientes.map((p) => (
                <tr key={p.id}>
                  <td>{p.nome_completo}</td>
                  <td>{p.tipo_atendimento}</td>
                  <td>{formatarMoeda(p.valor_sessao)}</td>
                  <td>{p.total_sessoes_realizadas}</td>
                  <td>{p.sessoes_pagas}</td>
                  <td>{p.sessoes_a_receber}</td>
                  <td>{formatarMoeda(p.valor_a_receber)}</td>
                  <td>{formatarMoeda(p.valor_recebido)}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => handleSessaoAReceber(p)}
                    >
                      + Sessão (A Receber)
                    </button>{' '}
                    <button
                      type="button"
                      onClick={() => handleSessaoPaga(p)}
                    >
                      + Sessão (Paga)
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
    </section>
  );
}