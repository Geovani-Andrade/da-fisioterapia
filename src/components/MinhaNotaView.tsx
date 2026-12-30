import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  criarPedidoNotaFiscal,
  listarMeusPedidosNota,
  type PedidoNotaFiscal,
  type StatusPedidoNota,
} from '../services/clinicaService';
import { formatarCpfCnpj, validarCpfCnpj } from '../utils/documento';

interface MinhaNotaViewProps {
  nomePacienteLogado: string;
  /** Vínculo forte (perfis.paciente_id); null = conta antiga sem vínculo. */
  pacienteIdLogado?: string | null;
}

const ROTULO_STATUS: Record<StatusPedidoNota, string> = {
  pendente: 'Pendente',
  enviado_contador: 'Enviado ao contador',
  emitida: 'Emitida',
  recusado: 'Recusado',
};

interface OpcaoMes {
  /** Primeiro dia do mês, 'YYYY-MM-DD' (mes_referencia no banco). */
  valor: string;
  rotulo: string;
}

function opcoesUltimosMeses(quantidade = 6): OpcaoMes[] {
  const hoje = new Date();
  return Array.from({ length: quantidade }, (_, i) => {
    const data = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, '0');
    const nomeMes = data.toLocaleDateString('pt-BR', { month: 'long' });
    return {
      valor: `${ano}-${mes}-01`,
      rotulo: `${nomeMes} de ${ano}`,
    };
  });
}

function rotuloMesReferencia(mesReferencia: string): string {
  const [ano, mes] = mesReferencia.split('-').map(Number);
  if (!ano || !mes) return mesReferencia;
  const nomeMes = new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', {
    month: 'long',
  });
  return `${nomeMes} de ${ano}`;
}

export function MinhaNotaView({
  nomePacienteLogado,
  pacienteIdLogado = null,
}: MinhaNotaViewProps) {
  const meses = useMemo(() => opcoesUltimosMeses(6), []);
  const [mesSelecionado, setMesSelecionado] = useState(meses[0]?.valor ?? '');
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [endereco, setEndereco] = useState('');
  const [pedidos, setPedidos] = useState<PedidoNotaFiscal[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    async function carregar() {
      try {
        setCarregando(true);
        const lista = await listarMeusPedidosNota();
        if (!cancelado) setPedidos(lista);
      } catch (err) {
        if (!cancelado) {
          setErro(
            err instanceof Error
              ? err.message
              : 'Erro ao carregar seus pedidos de nota.',
          );
        }
      } finally {
        if (!cancelado) setCarregando(false);
      }
    }
    void carregar();
    return () => {
      cancelado = true;
    };
  }, []);

  const pedidoPendenteDoMes = pedidos.find(
    (p) => p.status === 'pendente' && p.mes_referencia === mesSelecionado,
  );

  async function handlePedirNota(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setAviso(null);

    const nome = nomePacienteLogado.trim();
    if (!nome) {
      setErro(
        'Não conseguimos identificar seu nome no cadastro. Fale com a clínica para pedir sua nota.',
      );
      return;
    }
    if (!mesSelecionado) {
      setErro('Selecione o mês das sessões.');
      return;
    }
    const documento = validarCpfCnpj(cpfCnpj);
    if (!documento) {
      setErro('CPF/CNPJ inválido. Confira os números digitados.');
      return;
    }
    if (!endereco.trim()) {
      setErro('Informe seu endereço completo para a nota fiscal.');
      return;
    }
    if (pedidoPendenteDoMes) {
      setErro(
        'Você já tem um pedido pendente para este mês. Aguarde o andamento dele em "Meus pedidos".',
      );
      return;
    }

    try {
      setEnviando(true);
      const novoPedido = await criarPedidoNotaFiscal({
        paciente_id: pacienteIdLogado,
        paciente_nome: nome,
        cpf_cnpj: documento,
        endereco: endereco.trim(),
        mes_referencia: mesSelecionado,
      });
      setPedidos((atual) => [novoPedido, ...atual]);
      setAviso(
        `Pedido enviado! A nota de ${rotuloMesReferencia(mesSelecionado)} ` +
          'será preparada pela clínica e enviada ao contador. ' +
          'Você acompanha o andamento em "Meus pedidos".',
      );
    } catch (err) {
      setErro(
        err instanceof Error
          ? err.message
          : 'Erro ao enviar o pedido de nota fiscal.',
      );
      // Se foi duplicidade, recarrega para mostrar o pedido que já existe.
      try {
        setPedidos(await listarMeusPedidosNota());
      } catch {
        // mantém a lista atual
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="mn2">
      <div className="mn2-head">
        <h2>Nota Fiscal</h2>
        <p className="mn2-resumo-linha">
          Peça a nota fiscal das suas sessões pagas. A clínica confere o valor
          no sistema e encaminha ao contador.
        </p>
      </div>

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

      <div className="card mn2-form-card">
        <h3>Pedir nota fiscal</h3>
        <form onSubmit={handlePedirNota} className="form-grid">
          <div className="field">
            <label htmlFor="mn-mes">Mês das sessões</label>
            <select
              id="mn-mes"
              value={mesSelecionado}
              onChange={(e) => setMesSelecionado(e.target.value)}
            >
              {meses.map((mes) => (
                <option key={mes.valor} value={mes.valor}>
                  {mes.rotulo}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="mn-cpf">CPF/CNPJ para a nota</label>
            <input
              id="mn-cpf"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={cpfCnpj}
              onChange={(e) => setCpfCnpj(formatarCpfCnpj(e.target.value))}
              placeholder="000.000.000-00"
              required
            />
          </div>

          <div className="field field-full">
            <label htmlFor="mn-endereco">Endereço completo</label>
            <input
              id="mn-endereco"
              type="text"
              autoComplete="street-address"
              value={endereco}
              onChange={(e) => setEndereco(e.target.value)}
              placeholder="Rua, número, bairro, cidade - UF"
              required
            />
          </div>

          {pedidoPendenteDoMes && (
            <p className="mn2-aviso-pendente field-full" role="status">
              Você já tem um pedido pendente para{' '}
              {rotuloMesReferencia(mesSelecionado)}. Ele aparece em “Meus
              pedidos” abaixo.
            </p>
          )}

          <div className="field field-full mn2-form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={enviando || Boolean(pedidoPendenteDoMes)}
            >
              {enviando ? 'Enviando pedido...' : 'Pedir nota fiscal'}
            </button>
          </div>
        </form>
      </div>

      <h3 className="mn2-sec">Meus pedidos</h3>
      {carregando ? (
        <div className="mn2-empty">
          <p>Carregando seus pedidos...</p>
        </div>
      ) : pedidos.length === 0 ? (
        <div className="mn2-empty">
          <p>Você ainda não pediu nenhuma nota fiscal por aqui.</p>
        </div>
      ) : (
        <div className="mn2-list">
          {pedidos.map((pedido) => (
            <article key={pedido.id} className="mn2-card">
              <div className="mn2-body">
                <div className="mn2-name">
                  Nota de {rotuloMesReferencia(pedido.mes_referencia)}
                  <span
                    className={`mn2-pill mn2-pill-${pedido.status}`}
                  >
                    {ROTULO_STATUS[pedido.status]}
                  </span>
                </div>
                <div className="mn2-meta">
                  Pedido em{' '}
                  {new Date(pedido.criado_em).toLocaleDateString('pt-BR')}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
