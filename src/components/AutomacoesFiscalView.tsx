import { useEffect, useState, type FormEvent } from 'react';
import { listarPacientes } from '../services/clinicaService';
import type { Paciente } from '../types/clinica';

interface RascunhoNotaFiscal {
  id: string;
  pacienteNome: string;
  cpfCnpjTomador: string;
  descricaoServico: string;
  valor: number;
  dataEmissao: string;
  status: 'Rascunho pronto para API NFS-e';
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function limparTelefoneParaWhatsApp(telefone: string | null): string | null {
  if (!telefone) return null;
  const apenasDigitos = telefone.replace(/\D/g, '');
  if (!apenasDigitos) return null;
  return apenasDigitos.startsWith('55')
    ? apenasDigitos
    : `55${apenasDigitos}`;
}

export function AutomacoesFiscalView() {
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Configuração de avisos WhatsApp
  const [lembretePacienteAtivo, setLembretePacienteAtivo] = useState(true);
  const [avisoAgendaFisioAtivo, setAvisoAgendaFisioAtivo] = useState(true);
  const [whatsappFisio, setWhatsappFisio] = useState('');
  const [pacienteWhatsId, setPacienteWhatsId] = useState('');
  const [dataHoraSessaoTexto, setDataHoraSessaoTexto] = useState(
    'amanhã às 14:00',
  );

  // Pré-emissão de Nota Fiscal (NFS-e)
  const [pacienteNfId, setPacienteNfId] = useState('');
  const [cpfCnpjTomador, setCpfCnpjTomador] = useState('');
  const [valorNfTexto, setValorNfTexto] = useState('');
  const [descricaoNf, setDescricaoNf] = useState(
    'Atendimento de Fisioterapia (sessão individual de 50 minutos)',
  );
  const [notasGeradas, setNotasGeradas] = useState<RascunhoNotaFiscal[]>([]);

  useEffect(() => {
    async function carregar() {
      try {
        setCarregando(true);
        const lista = await listarPacientes();
        const ativos = lista.filter((p) => p.ativo);
        setPacientes(ativos);
        if (ativos.length > 0) {
          setPacienteWhatsId(ativos[0].id);
          setPacienteNfId(ativos[0].id);
          setValorNfTexto(String(ativos[0].valor_sessao));
        }
      } catch (err) {
        setErro(
          err instanceof Error ? err.message : 'Erro ao carregar pacientes.',
        );
      } finally {
        setCarregando(false);
      }
    }
    carregar();
  }, []);

  function handleTrocarPacienteNf(novoId: string) {
    setPacienteNfId(novoId);
    const encontrado = pacientes.find((p) => p.id === novoId);
    if (encontrado) {
      setValorNfTexto(String(encontrado.valor_sessao));
    }
  }

  function abrirWhatsAppPaciente() {
    const paciente = pacientes.find((p) => p.id === pacienteWhatsId);
    if (!paciente) {
      setErro('Selecione um paciente para enviar a mensagem.');
      return;
    }

    const numero = limparTelefoneParaWhatsApp(paciente.telefone);
    if (!numero) {
      setErro(
        `O paciente ${paciente.nome_completo} não possui telefone cadastrado.`,
      );
      return;
    }

    setErro(null);
    const mensagem = `Olá, ${paciente.nome_completo}! Passando para confirmar sua sessão de fisioterapia na DA Fisioterapia (${dataHoraSessaoTexto}). Qualquer imprevisto, nos avise por aqui.`;
    const url = `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function handleGerarRascunhoNf(e: FormEvent) {
    e.preventDefault();
    const paciente = pacientes.find((p) => p.id === pacienteNfId);
    const valorNum = Number(valorNfTexto.replace(',', '.'));

    if (!paciente || Number.isNaN(valorNum) || valorNum <= 0) {
      setErro('Selecione o paciente e informe um valor válido para a nota.');
      return;
    }

    setErro(null);
    const novaNota: RascunhoNotaFiscal = {
      id: String(Date.now()),
      pacienteNome: paciente.nome_completo,
      cpfCnpjTomador: cpfCnpjTomador.trim() || 'Não informado',
      descricaoServico: descricaoNf.trim(),
      valor: valorNum,
      dataEmissao: new Date().toLocaleDateString('pt-BR'),
      status: 'Rascunho pronto para API NFS-e',
    };

    setNotasGeradas((atual) => [novaNota, ...atual]);
    setAviso(
      `Rascunho de NFS-e gerado para ${paciente.nome_completo} (${formatarMoeda(valorNum)}).`,
    );
  }

  return (
    <section>
      <h2>WhatsApp Automático e Notas Fiscais (NFS-e)</h2>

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
        <h3>Comunicação e Avisos via WhatsApp</h3>

        <div className="form-grid" style={{ marginBottom: '14px' }}>
          <div className="field field-checkbox">
            <label>
              <input
                type="checkbox"
                checked={lembretePacienteAtivo}
                onChange={(e) => setLembretePacienteAtivo(e.target.checked)}
              />
              Lembrete automático 24h antes para pacientes
            </label>
          </div>

          <div className="field field-checkbox">
            <label>
              <input
                type="checkbox"
                checked={avisoAgendaFisioAtivo}
                onChange={(e) => setAvisoAgendaFisioAtivo(e.target.checked)}
              />
              Resumo diário e alterações de agenda para as fisios
            </label>
          </div>

          <div className="field">
            <label htmlFor="whats-fisio">WhatsApp da Fisioterapeuta</label>
            <input
              id="whats-fisio"
              type="text"
              value={whatsappFisio}
              onChange={(e) => setWhatsappFisio(e.target.value)}
              placeholder="Ex.: (35) 99999-9999"
            />
          </div>

          <div className="field">
            <button
              type="button"
              className="btn"
              onClick={() =>
                setAviso(
                  'Preferências de automação salvas (prontas para integração com API WhatsApp / Edge Function).',
                )
              }
            >
              Salvar Regras de Aviso
            </button>
          </div>
        </div>

        <hr style={{ border: 0, borderTop: '1px solid var(--border)', margin: '14px 0' }} />

        <h4>Disparo Rápido de Confirmação (1 clique)</h4>
        {carregando ? (
          <p>Carregando pacientes...</p>
        ) : (
          <div className="form-grid">
            <div className="field">
              <label htmlFor="whats-paciente">Paciente</label>
              <select
                id="whats-paciente"
                value={pacienteWhatsId}
                onChange={(e) => setPacienteWhatsId(e.target.value)}
              >
                {pacientes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome_completo} ({p.telefone || 'sem telefone'})
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="whats-horario">Dia / Horário da sessão</label>
              <input
                id="whats-horario"
                type="text"
                value={dataHoraSessaoTexto}
                onChange={(e) => setDataHoraSessaoTexto(e.target.value)}
                placeholder="Ex.: quinta-feira às 15:00"
              />
            </div>

            <div className="field">
              <button
                type="button"
                className="btn btn-success"
                onClick={abrirWhatsAppPaciente}
              >
                Abrir WhatsApp com Mensagem
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <h3>Emissão de Nota Fiscal de Serviço (NFS-e)</h3>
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
            <button type="submit" className="btn btn-primary">
              Preparar NFS-e
            </button>
          </div>
        </form>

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
                    <td>{nf.dataEmissao}</td>
                    <td>
                      <strong>{nf.pacienteNome}</strong>
                    </td>
                    <td>{nf.cpfCnpjTomador}</td>
                    <td>{nf.descricaoServico}</td>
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