import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../services/supabase';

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
}

export function LoginView({ onAcessarPublico }: LoginViewProps) {
  const [modo, setModo] = useState<ModoAcesso>('login');
  const [nomeCompleto, setNomeCompleto] = useState('');
  const [tipoPerfil, setTipoPerfil] = useState<TipoPerfilConta>('paciente');
  const [fisioterapeutas, setFisioterapeutas] = useState<
    FisioterapeutaOpcao[]
  >([]);
  const [carregandoFisios, setCarregandoFisios] = useState(false);
  const [fisioterapeutaId, setFisioterapeutaId] = useState('');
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
      const { data, error } = await supabase
        .from('perfis')
        .select('id, nome_completo, crefito, telefone')
        .eq('tipo_perfil', 'fisioterapeuta')
        .order('nome_completo', { ascending: true });

      if (!ativo) return;
      if (!error && data) {
        setFisioterapeutas(data);
        if (data.length === 1 && !fisioterapeutaId) {
          setFisioterapeutaId(data[0].id);
        }
      }
      setCarregandoFisios(false);
    }

    void buscarFisioterapeutas();
    return () => {
      ativo = false;
    };
  }, [modo, tipoPerfil]);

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

      if (!data.session) {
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
    <section>
      <h2>Acesso</h2>

      {avisoSucesso && (
        <div className="alert-success" role="status">
          {avisoSucesso}
        </div>
      )}

      {erro && (
        <div className="alert-error" role="alert">
          {erro}
        </div>
      )}

      <div className="card" style={{ maxWidth: '460px' }}>
        <div className="actions-group" style={{ marginBottom: '16px' }}>
          <button
            type="button"
            className={`btn ${modo === 'login' ? 'btn-primary' : ''}`}
            onClick={() => {
              setModo('login');
              setErro(null);
            }}
            disabled={modo === 'login'}
          >
            Entrar
          </button>
          <button
            type="button"
            className={`btn ${modo === 'cadastro' ? 'btn-primary' : ''}`}
            onClick={() => {
              setModo('cadastro');
              setErro(null);
              setAvisoSucesso(null);
            }}
            disabled={modo === 'cadastro'}
          >
            Cadastro
          </button>
        </div>

        <h3>{modo === 'login' ? 'Entrar' : 'Cadastro'}</h3>
        <p style={{ marginBottom: '14px' }}>
          {modo === 'login' ? 'Entrar' : 'Cadastro'}
        </p>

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
                <div className="field field-full">
                  <label htmlFor="cadastro-crefito">CREFITO</label>
                  <input
                    id="cadastro-crefito"
                    type="text"
                    value={crefito}
                    onChange={(e) => setCrefito(e.target.value)}
                    placeholder="CREFITO"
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
                  placeholder="Telefone"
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

          <div className="field field-full">
            <button
              type="submit"
              className="btn btn-primary"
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
          <div style={{ marginTop: '14px' }}>
            <button
              type="button"
              className="btn"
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