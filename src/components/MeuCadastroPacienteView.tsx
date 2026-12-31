import { useEffect, useState, type FormEvent } from 'react';
import {
  atualizarMeuEndereco,
  atualizarMinhaPreferenciaLocal,
  atualizarMeuWhatsApp,
  criarPedidoTrocaFisioterapeuta,
  formatarWhatsAppBr,
  listarFisioterapeutas,
  listarMeusPedidosTroca,
  resolverPacienteLogado,
  validarWhatsAppBr,
  type FisioterapeutaOpcao,
  type PacienteLogado,
  type PedidoTrocaFisioterapeuta,
} from '../services/clinicaService';
import {
  ENDERECO_VAZIO,
  validarEnderecoDomiciliar,
  type EnderecoPartes,
} from '../utils/endereco';
import { useRascunhoFormulario } from '../utils/rascunho';
import { CamposEndereco } from './CamposEndereco';
import { SeletorLocal } from './SeletorLocal';
import type { TipoAtendimento } from '../types/clinica';

// Área do paciente: corrigir o próprio WhatsApp e pedir troca de
// fisioterapeuta. A troca NÃO acontece na hora: o pedido vai para a
// fila da equipe (tela WhatsApp) e só muda depois da aprovação.
export function MeuCadastroPacienteView() {
  const [paciente, setPaciente] = useState<PacienteLogado | null>(null);
  const [whatsapp, setWhatsapp] = useState('');
  const [fisios, setFisios] = useState<FisioterapeutaOpcao[]>([]);
  const [fisioDesejadaId, setFisioDesejadaId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [pedidos, setPedidos] = useState<PedidoTrocaFisioterapeuta[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvandoWhats, setSalvandoWhats] = useState(false);
  const [enderecoPartes, setEnderecoPartes] =
    useState<EnderecoPartes>(ENDERECO_VAZIO);
  const [salvandoEndereco, setSalvandoEndereco] = useState(false);
  const [preferenciaLocal, setPreferenciaLocal] =
    useState<TipoAtendimento>('clinica');
  const [enviandoPedido, setEnviandoPedido] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    async function carregar() {
      try {
        const [eu, listaFisios] = await Promise.all([
          resolverPacienteLogado(),
          listarFisioterapeutas(),
        ]);
        if (!ativo) return;
        setPaciente(eu);
        setWhatsapp(eu?.telefone ? formatarWhatsAppBr(eu.telefone) : '');
        if (eu) {
          setPreferenciaLocal(
            eu.tipoAtendimento === 'domiciliar' ? 'domiciliar' : 'clinica',
          );
          setEnderecoPartes({
            cidade: eu.cidade?.trim() || 'Itajubá',
            bairro: eu.bairro ?? '',
            rua: eu.rua ?? '',
            numero: eu.numero ?? '',
            pontoReferencia: eu.pontoReferencia ?? '',
          });
        }
        setFisios(listaFisios);
        // Pedidos antigos são um extra: se a tabela ainda não existir
        // no banco, a tela continua funcionando sem a lista.
        try {
          const meus = await listarMeusPedidosTroca();
          if (ativo) setPedidos(meus);
        } catch {
          if (ativo) setPedidos([]);
        }
      } catch {
        if (ativo) {
          setErro('Não foi possível carregar seu cadastro. Tente de novo.');
        }
      } finally {
        if (ativo) setCarregando(false);
      }
    }
    void carregar();
    return () => {
      ativo = false;
    };
  }, []);

  // Rascunho automático do endereço: se sair para outro app no meio da
  // digitação, o que foi escrito volta. Só começa depois de carregar o
  // cadastro, para o formulário vazio não apagar o rascunho guardado.
  const rascunhoEndereco = useRascunhoFormulario(
    'rascunho-meu-endereco',
    carregando ? {} : { enderecoPartes, preferenciaLocal },
    (r) => {
      if (r.enderecoPartes && typeof r.enderecoPartes === 'object') {
        setEnderecoPartes({ ...ENDERECO_VAZIO, ...r.enderecoPartes });
      }
      if (r.preferenciaLocal === 'domiciliar' || r.preferenciaLocal === 'clinica') {
        setPreferenciaLocal(r.preferenciaLocal);
      }
    },
  );

  const pedidoPendente = pedidos.find((p) => p.status === 'pendente');
  const opcoesTroca = fisios.filter(
    (f) => f.id !== paciente?.fisioterapeutaId,
  );

  async function handleSalvarWhatsApp(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setAviso(null);
    if (!validarWhatsAppBr(whatsapp)) {
      setErro(
        'Confira o WhatsApp: precisa ter DDD + 9 + 8 números. Exemplo: (35) 9 9999-9999.',
      );
      return;
    }
    try {
      setSalvandoWhats(true);
      const salvo = await atualizarMeuWhatsApp(whatsapp);
      setWhatsapp(salvo);
      setPaciente((atual) =>
        atual ? { ...atual, telefone: salvo } : atual,
      );
      setAviso('WhatsApp atualizado! A clínica já usa o número novo.');
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao salvar o WhatsApp.',
      );
    } finally {
      setSalvandoWhats(false);
    }
  }

  async function handleSalvarEndereco(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setAviso(null);
    if (preferenciaLocal === 'domiciliar') {
      const erroEndereco = validarEnderecoDomiciliar(enderecoPartes);
      if (erroEndereco) {
        setErro(erroEndereco);
        return;
      }
    }
    try {
      setSalvandoEndereco(true);
      await atualizarMinhaPreferenciaLocal(preferenciaLocal);
      if (preferenciaLocal === 'domiciliar') {
        await atualizarMeuEndereco(enderecoPartes);
      }
      rascunhoEndereco.limpar();
      setAviso(
        preferenciaLocal === 'domiciliar'
          ? 'Preferência e endereço atualizados! Assim a fisioterapeuta acha sua casa sem demora.'
          : 'Preferência atualizada: atendimento na clínica.',
      );
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao salvar o endereço.',
      );
    } finally {
      setSalvandoEndereco(false);
    }
  }

  async function handlePedirTroca(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setAviso(null);
    if (!paciente) return;
    const desejada = opcoesTroca.find((f) => f.id === fisioDesejadaId);
    if (!desejada) {
      setErro('Escolha a fisioterapeuta que você quer.');
      return;
    }
    try {
      setEnviandoPedido(true);
      const pedido = await criarPedidoTrocaFisioterapeuta({
        paciente,
        fisioterapeutaDesejadaId: desejada.id,
        fisioterapeutaDesejadaNome: desejada.nome,
        motivo,
      });
      setPedidos((atual) => [pedido, ...atual]);
      setFisioDesejadaId('');
      setMotivo('');
      setAviso(
        'Pedido enviado! A equipe vai conferir e te avisa pelo WhatsApp. ' +
          'Por enquanto, sua fisioterapeuta continua a mesma.',
      );
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao enviar o pedido.',
      );
    } finally {
      setEnviandoPedido(false);
    }
  }

  if (carregando) {
    return (
      <section>
        <h2>Meu cadastro</h2>
        <p>Carregando...</p>
      </section>
    );
  }

  return (
    <section>
      <h2>Meu cadastro</h2>
      <p style={{ color: 'var(--muted)', marginTop: 0 }}>
        Corrija seu WhatsApp e, se quiser, peça para trocar de
        fisioterapeuta.
      </p>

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

      <div className="card" style={{ marginBottom: '16px' }}>
        <h3 style={{ marginTop: 0 }}>Meu WhatsApp</h3>
        <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
          É para este número que a clínica manda confirmações e avisos.
        </p>
        <form onSubmit={handleSalvarWhatsApp} className="form-grid">
          <div className="field field-full">
            <label htmlFor="meu-whatsapp">WhatsApp com DDD</label>
            <input
              id="meu-whatsapp"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="(35) 9 9999-9999"
              required
            />
          </div>
          <div className="field field-full">
            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', minHeight: '48px' }}
              disabled={salvandoWhats}
            >
              {salvandoWhats ? 'Salvando...' : 'Salvar WhatsApp'}
            </button>
          </div>
        </form>
      </div>

      <div className="card" style={{ marginBottom: '16px' }}>
        <h3 style={{ marginTop: 0 }}>Onde você prefere ser atendido?</h3>
        <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
          É só a sua preferência: cada sessão pode ser em outro local,
          é só combinar. Se for em domicílio, confira cidade, bairro,
          rua e número — e, se tiver, um ponto de referência.
        </p>
        {paciente?.endereco &&
          !paciente.rua &&
          !paciente.bairro && (
            <p className="endereco-antigo">
              Endereço gravado antes: <strong>{paciente.endereco}</strong>
              <br />
              Passe para os campos abaixo para ficar separado.
            </p>
          )}
        {rascunhoEndereco.restaurado && (
          <div className="rascunho-aviso" role="status">
            <span>Rascunho restaurado — continue de onde parou.</span>
            <button
              type="button"
              className="btn rascunho-limpar"
              onClick={() => {
                rascunhoEndereco.limpar();
                setEnderecoPartes(ENDERECO_VAZIO);
              }}
            >
              Limpar rascunho
            </button>
          </div>
        )}
        <form onSubmit={handleSalvarEndereco} className="form-grid">
          <SeletorLocal
            idBase="meu-local"
            rotulo="Preferência de local"
            valor={preferenciaLocal}
            onChange={setPreferenciaLocal}
          />
          <CamposEndereco
            prefixoId="meu"
            valor={enderecoPartes}
            onChange={setEnderecoPartes}
          />
          <div className="field field-full">
            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', minHeight: '48px' }}
              disabled={salvandoEndereco}
            >
              {salvandoEndereco ? 'Salvando...' : 'Salvar preferência e endereço'}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Minha fisioterapeuta</h3>
        <p style={{ fontSize: '0.95rem' }}>
          {paciente?.fisioterapeutaNome
            ? `Hoje quem te atende é ${paciente.fisioterapeutaNome}.`
            : 'Você ainda não tem uma fisioterapeuta vinculada.'}
        </p>

        {pedidoPendente ? (
          <p style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>
            Você já pediu para trocar para{' '}
            {pedidoPendente.fisioterapeuta_desejada_nome} e a equipe está
            conferindo. Assim que decidirem, te avisamos pelo WhatsApp.
          </p>
        ) : opcoesTroca.length === 0 ? (
          <p style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>
            No momento não há outra fisioterapeuta disponível para troca.
            Se precisar, fale com a clínica pelo WhatsApp.
          </p>
        ) : (
          <form onSubmit={handlePedirTroca} className="form-grid">
            <div className="field field-full">
              <label htmlFor="troca-fisio">
                Quero trocar para
              </label>
              <select
                id="troca-fisio"
                value={fisioDesejadaId}
                onChange={(e) => setFisioDesejadaId(e.target.value)}
                required
              >
                <option value="">Escolha a fisioterapeuta</option>
                {opcoesTroca.map((fisio) => (
                  <option key={fisio.id} value={fisio.id}>
                    {fisio.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="field field-full">
              <label htmlFor="troca-motivo">Motivo (se quiser contar)</label>
              <textarea
                id="troca-motivo"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Ex.: horário, bairro, indicação..."
                rows={3}
              />
            </div>
            <div className="field field-full">
              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', minHeight: '48px' }}
                disabled={enviandoPedido}
              >
                {enviandoPedido ? 'Enviando...' : 'Pedir troca'}
              </button>
              <p
                style={{
                  color: 'var(--muted)',
                  fontSize: '0.85rem',
                  marginBottom: 0,
                }}
              >
                O pedido vai para a equipe conferir. Sua fisioterapeuta só
                muda depois da aprovação, e seu histórico continua o mesmo.
              </p>
            </div>
          </form>
        )}

        {pedidos.some((p) => p.status !== 'pendente') && (
          <>
            <h4 style={{ marginBottom: '6px' }}>Pedidos anteriores</h4>
            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.9rem' }}>
              {pedidos
                .filter((p) => p.status !== 'pendente')
                .map((p) => (
                  <li key={p.id}>
                    Troca para {p.fisioterapeuta_desejada_nome}:{' '}
                    {p.status === 'aprovado' ? 'aprovada' : 'não aprovada'}
                    {p.decidido_em
                      ? ` em ${new Date(p.decidido_em).toLocaleDateString('pt-BR')}`
                      : ''}
                  </li>
                ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
