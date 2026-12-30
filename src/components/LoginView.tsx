import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../services/supabase';
import { listarFisioterapeutas } from '../services/clinicaService';

type ModoAcesso = 'login' | 'cadastro';
type TipoPerfilConta = 'paciente' | 'fisioterapeuta';

interface FisioterapeutaOpcao {
  id: string;
  nome_completo: string;
  crefito: string | null;
  telefone: string | null;
}

interface LoginViewProps {
  onAcessarPublico?: () => void;
  modoInicial?: ModoAcesso;
  tipoInicial?: TipoPerfilConta;
  fisioterapeutaInicialId?: string;
}

export function LoginView({
  onAcessarPublico,
  modoInicial = 'login',
  tipoInicial = 'paciente',
  fisioterapeutaInicialId = '',
}: LoginViewProps) {
  const [modo, setModo] = useState<ModoAcesso>(modoInicial);
  const [nomeCompleto, setNomeCompleto] = useState('');
  const [tipoPerfil, setTipoPerfil] = useState<TipoPerfilConta>(tipoInicial);
  const [fisioterapeutas, setFisioterapeutas] = useState<
    FisioterapeutaOpcao[]
  >([]);
  const [carregandoFisios, setCarregandoFisios] = useState(false);
  const [fisioterapeutaId, setFisioterapeutaId] = useState(fisioterapeutaInicialId);
  const [crefito, setCrefito] = useState('');
  const [telefone, setTelefone] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [avisoSucesso, setAvisoSucesso] = useState<string | null>(null);

  useEffect(() => {
    if (modo !== 'cadastro' || tipoPerfil !== 'paciente') return;

    let ativo = true;
    async function buscarFisioterapeutas() {
      setCarregandoFisios(true);
      // Via função estreita no banco (perfis não é legível por inteiro);
      // listarFisioterapeutas já tem reserva para a consulta direta.
      const lista = await listarFisioterapeutas();

      if (!ativo) return;
      const data = lista.map((fisio) => ({
        id: fisio.id,
        nome_completo: fisio.nome,
        crefito: fisio.crefito ?? null,
        telefone: fisio.telefone,
      }));
      setFisioterapeutas(data);
      if (
        fisioterapeutaInicialId &&
        data.some((f) => f.id === fisioterapeutaInicialId)
      ) {
        setFisioterapeutaId(fisioterapeutaInicialId);
      } else if (data.length === 1) {
        setFisioterapeutaId(data[0].id);
      }
      setCarregandoFisios(false);
    }

    void buscarFisioterapeutas();
    return () => {
      ativo = false;
    };
  }, [modo, tipoPerfil, fisioterapeutaInicialId]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !senha) return;

    try {
      setCarregando(true);
      setErro(null);
      setAvisoSucesso(null);

      if (modo === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password: senha,
        });

        if (error) {
          setErro(
            error.message === 'Invalid login credentials'
              ? 'E-mail ou senha inválidos.'
              : `Erro ao entrar: ${error.message}`,
          );
        }
        return;
      }

      if (!nomeCompleto.trim()) {
        setErro('Informe o nome completo para criar a conta.');
        return;
      }

      if (tipoPerfil === 'fisioterapeuta' && !crefito.trim()) {
        setErro('Informe o CREFITO para criar a conta de fisioterapeuta.');
        return;
      }

      if (tipoPerfil === 'fisioterapeuta' && !telefone.trim()) {
        setErro('Informe o telefone/WhatsApp para criar a conta de fisioterapeuta.');
        return;
      }

      if (senha.length < 6) {
        setErro('A senha deve ter pelo menos 6 caracteres.');
        return;
      }

      const fisioSelecionada = fisioterapeutas.find(
        (f) => f.id === fisioterapeutaId,
      );

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password: senha,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            nome_completo: nomeCompleto.trim(),
            tipo_perfil: tipoPerfil,
            crefito: tipoPerfil === 'fisioterapeuta' ? crefito.trim() : '',
            telefone: telefone.trim(),
            fisioterapeuta_id:
              tipoPerfil === 'paciente' ? fisioterapeutaId || null : null,
            fisioterapeuta_nome:
              tipoPerfil === 'paciente'
                ? fisioSelecionada?.nome_completo || null
                : null,
            fisioterapeuta_whatsapp:
              tipoPerfil === 'paciente'
                ? fisioSelecionada?.telefone || null
                : null,
          },
        },
      });

      if (error) {
        setErro(`Erro ao criar conta: ${error.message}`);
        return;
      }

      if (data.user) {
        await supabase.from('perfis').upsert({
          id: data.user.id,
          email: email.trim().toLowerCase(),
          nome_completo: nomeCompleto.trim(),
          tipo_perfil: tipoPerfil,
          crefito:
            tipoPerfil === 'fisioterapeuta' ? crefito.trim() || null : null,
          telefone: telefone.trim() || null,
          fisioterapeuta_id:
            tipoPerfil === 'paciente' ? fisioterapeutaId || null : null,
          // Fisio nasce pendente e só entra após aprovação do gestor;
          // o banco também força isso (trigger), aqui é explícito.
          status_aprovacao:
            tipoPerfil === 'fisioterapeuta' ? 'pendente' : 'aprovado',
        });

        if (tipoPerfil === 'paciente' && fisioSelecionada) {
          await supabase
            .from('pacientes')
            .update({
              fisioterapeuta_id: fisioSelecionada.id,
              fisioterapeuta_nome: fisioSelecionada.nome_completo,
              fisioterapeuta_whatsapp: fisioSelecionada.telefone,
            })
            .ilike('nome_completo', nomeCompleto.trim());
        }
      }

      if (tipoPerfil === 'fisioterapeuta') {
        setAvisoSucesso(
          data.session
            ? 'Cadastro recebido! Você entra após a aprovação da Viver Melhor Fisioterapia.'
            : 'Cadastro recebido! Verifique seu e-mail para confirmar a conta. Você entra após a aprovação da Viver Melhor Fisioterapia.',
        );
        setModo('login');
        setSenha('');
      } else if (!data.session) {
        setAvisoSucesso(
          'Conta criada com sucesso! Verifique seu e-mail para confirmar o cadastro e depois faça login.',
        );
        setModo('login');
        setSenha('');
      }
    } catch (err) {
      setErro(
        err instanceof Error
          ? err.message
          : 'Falha inesperada ao processar a solicitação.',
      );
    } finally {
      setCarregando(false);
    }
  }

  return (
    <section
      style={{
        maxWidth: '420px',
        margin: '0 auto',
        paddingTop: '8px',
      }}
    >
      <h2 style={{ textAlign: 'center', marginBottom: '18px' }}>Acesso</h2>

      {avisoSucesso && (
        <div
          className="alert-success"
          role="status"
          style={{ textAlign: 'center' }}
        >
          {avisoSucesso}
        </div>
      )}

      {erro && (
        <div
          className="alert-error"
          role="alert"
          style={{ textAlign: 'center' }}
        >
          {erro}
        </div>
      )}

      <div
        className="card"
        style={{
          padding: '24px 20px',
          borderRadius: '16px',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px',
            marginBottom: '20px',
            padding: '4px',
            backgroundColor: 'var(--bg, #f1f5f9)',
            borderRadius: '10px',
          }}
        >
          <button
            type="button"
            className="btn"
            style={{
              width: '100%',
              margin: 0,
              fontWeight: modo === 'login' ? 600 : 400,
              backgroundColor:
                modo === 'login' ? '#ffffff' : 'transparent',
              color:
                modo === 'login'
                  ? 'var(--primary, #0f62fe)'
                  : 'var(--muted, #64748b)',
              border: 'none',
              boxShadow:
                modo === 'login' ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
            }}
            onClick={() => {
              setModo('login');
              setErro(null);
            }}
          >
            Login
          </button>
          <button
            type="button"
            className="btn"
            style={{
              width: '100%',
              margin: 0,
              fontWeight: modo === 'cadastro' ? 600 : 400,
              backgroundColor:
                modo === 'cadastro' ? '#ffffff' : 'transparent',
              color:
                modo === 'cadastro'
                  ? 'var(--primary, #0f62fe)'
                  : 'var(--muted, #64748b)',
              border: 'none',
              boxShadow:
                modo === 'cadastro'
                  ? '0 1px 3px rgba(0, 0, 0, 0.1)'
                  : 'none',
            }}
            onClick={() => {
              setModo('cadastro');
              setErro(null);
              setAvisoSucesso(null);
            }}
          >
            Cadastro
          </button>
        </div>

        <h3
          style={{
            textAlign: 'center',
            marginBottom: '18px',
            fontSize: '1.15rem',
          }}
        >
          {modo === 'login' ? 'Bem-vindo' : 'Nova Conta'}
        </h3>

        <form onSubmit={handleSubmit} className="form-grid">
          {modo === 'cadastro' && (
            <>
              <div className="field field-full">
                <label htmlFor="cadastro-nome">Nome</label>
                <input
                  id="cadastro-nome"
                  type="text"
                  value={nomeCompleto}
                  onChange={(e) => setNomeCompleto(e.target.value)}
                  placeholder="Nome"
                  required
                />
              </div>

              <div className="field field-full">
                <label htmlFor="cadastro-perfil">Perfil</label>
                <select
                  id="cadastro-perfil"
                  value={tipoPerfil}
                  onChange={(e) =>
                    setTipoPerfil(e.target.value as TipoPerfilConta)
                  }
                >
                  <option value="paciente">Paciente</option>
                  <option value="fisioterapeuta">Fisioterapeuta</option>
                </select>
              </div>

              {tipoPerfil === 'paciente' && (
                <div className="field field-full">
                  <label htmlFor="cadastro-fisio">Fisioterapeuta</label>
                  {carregandoFisios ? (
                    <p style={{ margin: 0, fontSize: '0.88rem' }}>
                      Carregando...
                    </p>
                  ) : fisioterapeutas.length === 0 ? (
                    <p
                      style={{
                        margin: 0,
                        fontSize: '0.85rem',
                        color: 'var(--muted)',
                      }}
                    >
                      Indisponível
                    </p>
                  ) : (
                    <select
                      id="cadastro-fisio"
                      value={fisioterapeutaId}
                      onChange={(e) => setFisioterapeutaId(e.target.value)}
                    >
                      <option value="">Pendente</option>
                      {fisioterapeutas.map((fisio) => (
                        <option key={fisio.id} value={fisio.id}>
                          {fisio.nome_completo}
                          {fisio.crefito ? ` (${fisio.crefito})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {tipoPerfil === 'fisioterapeuta' && (
                <p
                  className="field field-full"
                  style={{ margin: 0, fontSize: '0.86rem', color: 'var(--muted)' }}
                >
                  Cadastro de fisioterapeuta: você entra na plataforma após a
                  aprovação da equipe.
                </p>
              )}

              {tipoPerfil === 'fisioterapeuta' && (
                <div className="field field-full">
                  <label htmlFor="cadastro-crefito">CREFITO</label>
                  <input
                    id="cadastro-crefito"
                    type="text"
                    value={crefito}
                    onChange={(e) => setCrefito(e.target.value)}
                    placeholder="CREFITO"
                    required
                  />
                </div>
              )}

              <div className="field field-full">
                <label htmlFor="cadastro-telefone">Telefone</label>
                <input
                  id="cadastro-telefone"
                  type="tel"
                  value={telefone}
                  onChange={(e) => setTelefone(e.target.value)}
                  placeholder={
                    tipoPerfil === 'fisioterapeuta'
                      ? 'Telefone/WhatsApp'
                      : 'Telefone'
                  }
                  required={tipoPerfil === 'fisioterapeuta'}
                />
              </div>
            </>
          )}

          <div className="field field-full">
            <label htmlFor="login-email">E-mail</label>
            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="E-mail"
              required
            />
          </div>

          <div className="field field-full">
            <label htmlFor="login-senha">Senha</label>
            <input
              id="login-senha"
              type="password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              placeholder="Senha"
              required
            />
          </div>

          <div className="field field-full" style={{ marginTop: '6px' }}>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={carregando}
            >
              {carregando
                ? 'Aguarde...'
                : modo === 'login'
                  ? 'Entrar'
                  : 'Cadastrar'}
            </button>
          </div>
        </form>

        {onAcessarPublico && (
          <div
            style={{
              marginTop: '16px',
              paddingTop: '14px',
              borderTop: '1px solid var(--border, #e2e8f0)',
              textAlign: 'center',
            }}
          >
            <button
              type="button"
              className="btn"
              style={{ width: '100%' }}
              onClick={onAcessarPublico}
            >
              Mural
            </button>
          </div>
        )}
      </div>
    </section>
  );
}