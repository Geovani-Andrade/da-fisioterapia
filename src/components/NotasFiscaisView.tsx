import { useEffect, useState, type FormEvent } from 'react';
import {
  criarRascunhoNotaFiscal,
  listarNotasFiscais,
  listarPacientes,
} from '../services/clinicaService';
import type { NotaFiscal, Paciente } from '../types/clinica';

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatarData(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return iso;
  return data.toLocaleDateString('pt-BR');
}

export function NotasFiscaisView() {
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [pacienteNfId, setPacienteNfId] = useState('');
  const [cpfCnpjTomador, setCpfCnpjTomador] = useState('');
  const [valorNfTexto, setValorNfTexto] = useState('');
  const [descricaoNf, setDescricaoNf] = useState(
    'Atendimento de Fisioterapia (sessão individual de 50 minutos)',
  );
  const [notasGeradas, setNotasGeradas] = useState<NotaFiscal[]>([]);

  useEffect(() => {
    async function carregar() {
      try {
        setCarregando(true);
        const [listaPacientes, listaNotas] = await Promise.all([
          listarPacientes(),
          listarNotasFiscais(),
        ]);

        const ativos = listaPacientes.filter((p) => p.ativo);
        setPacientes(ativos);
        setNotasGeradas(listaNotas);

        if (ativos.length > 0) {
          setPacienteNfId(ativos[0].id);
          setValorNfTexto(String(ativos[0].valor_sessao));
        }
      } catch (err) {
        setErro(
          err instanceof Error
            ? err.message
            : 'Erro ao carregar dados de notas fiscais.',
        );
      } finally {
        setCarregando(false);
      }
    }

    void carregar();
  }, []);

  function handleTrocarPacienteNf(novoId: string) {
    setPacienteNfId(novoId);
    const encontrado = pacientes.find((p) => p.id === novoId);
    if (encontrado) {
      setValorNfTexto(String(encontrado.valor_sessao));
    }
  }

  async function handleGerarRascunhoNf(e: FormEvent) {
    e.preventDefault();
    const paciente = pacientes.find((p) => p.id === pacienteNfId);
    const valorNum = Number(valorNfTexto.replace(',', '.'));

    if (!paciente || Number.isNaN(valorNum) || valorNum <= 0) {
      setErro('Selecione o paciente e informe um valor válido para a nota.');
      return;
    }

    try {
      setSalvando(true);
      setErro(null);
      setAviso(null);

      const novaNota = await criarRascunhoNotaFiscal({
        paciente_id: paciente.id,
        paciente_nome: paciente.nome_completo,
        cpf_cnpj_tomador: cpfCnpjTomador.trim() || 'Não informado',
        descricao_servico: descricaoNf.trim(),
        valor: valorNum,
      });

      setNotasGeradas((atual) => [novaNota, ...atual]);
      setAviso(
        `Rascunho de NFS-e salvo no banco para ${novaNota.paciente_nome} (${formatarMoeda(novaNota.valor)}).`,
      );
    } catch (err) {
      setErro(
        err instanceof Error
          ? err.message
          : 'Erro ao salvar rascunho de NFS-e.',
      );
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section>
      <h2>Notas Fiscais de Serviço (NFS-e)</h2>

      {aviso && (
        <div className="alert-success" role="status">
          {aviso}
        </div>
      )}
      {erro && (
        <div className="alert-error" role="alert">
          {erro}
        </div>
      )}

      <div className="card">
        <h3>Preparar Emissão de NFS-e</h3>
        {carregando ? (
          <p>Carregando dados...</p>
        ) : (
          <form onSubmit={handleGerarRascunhoNf} className="form-grid">
            <div className="field">
              <label htmlFor="nf-paciente">Paciente / Tomador</label>
              <select
                id="nf-paciente"
                value={pacienteNfId}
                onChange={(e) => handleTrocarPacienteNf(e.target.value)}
              >
                {pacientes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome_completo}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="nf-doc">CPF ou CNPJ do Tomador</label>
              <input
                id="nf-doc"
                type="text"
                value={cpfCnpjTomador}
                onChange={(e) => setCpfCnpjTomador(e.target.value)}
                placeholder="000.000.000-00"
              />
            </div>

            <div className="field">
              <label htmlFor="nf-valor">Valor do Serviço (R$)</label>
              <input
                id="nf-valor"
                type="text"
                value={valorNfTexto}
                onChange={(e) => setValorNfTexto(e.target.value)}
                required
              />
            </div>

            <div className="field field-full">
              <label htmlFor="nf-descricao">Discriminação do Serviço</label>
              <input
                id="nf-descricao"
                type="text"
                value={descricaoNf}
                onChange={(e) => setDescricaoNf(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={salvando}
              >
                {salvando ? 'Salvando...' : 'Preparar NFS-e'}
              </button>
            </div>
          </form>
        )}

        {notasGeradas.length > 0 && (
          <div className="table-wrap" style={{ marginTop: '16px' }}>
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Paciente</th>
                  <th>CPF/CNPJ</th>
                  <th>Serviço</th>
                  <th>Valor</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {notasGeradas.map((nf) => (
                  <tr key={nf.id}>
                    <td>{formatarData(nf.created_at)}</td>
                    <td>
                      <strong>{nf.paciente_nome}</strong>
                    </td>
                    <td>{nf.cpf_cnpj_tomador}</td>
                    <td>{nf.descricao_servico}</td>
                    <td>{formatarMoeda(nf.valor)}</td>
                    <td>
                      <span className="badge badge-pago">{nf.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}