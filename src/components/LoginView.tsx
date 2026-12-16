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
      <h2>Acesso à Área Clínica</h2>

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
            Criar Conta
          </button>
        </div>

        <h3>
          {modo === 'login'
            ? 'Entrar no DA Fisioterapia'
            : 'Criar Conta no DA Fisioterapia'}
        </h3>
        <p style={{ marginBottom: '14px' }}>
          {modo === 'login'
            ? 'Use seu e-mail e senha cadastrados para acessar o sistema.'
            : 'Crie uma conta como Paciente ou Fisioterapeuta.'}
        </p>

        <form onSubmit={handleSubmit} className="form-grid">
          {modo === 'cadastro' && (
            <>
              <div className="field field-full">
                <label htmlFor="cadastro-nome">Nome completo</label>
                <input
                  id="cadastro-nome"
                  type="text"
                  value={nomeCompleto}
                  onChange={(e) => setNomeCompleto(e.target.value)}
                  placeholder="Ex.: Maria Clara Silva"
                  required
                />
              </div>

              <div className="field field-full">
                <label htmlFor="cadastro-perfil">Tipo de conta</label>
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
                  <label htmlFor="cadastro-fisio">
                    Sua fisioterapeuta
                  </label>
                  {carregandoFisios ? (
                    <p style={{ margin: 0, fontSize: '0.88rem' }}>
                      Carregando fisioterapeutas...
                    </p>
                  ) : fisioterapeutas.length === 0 ? (
                    <p
                      style={{
                        margin: 0,
                        fontSize: '0.85rem',
                        color: 'var(--muted)',
                      }}
                    >
                      Nenhuma fisioterapeuta cadastrada ainda. Você pode criar
                      sua conta agora e vincular assim que o cadastro da
                      profissional for realizado.
                    </p>
                  ) : (
                    <select
                      id="cadastro-fisio"
                      value={fisioterapeutaId}
                      onChange={(e) => setFisioterapeutaId(e.target.value)}
                    >
                      <option value="">
                        Ainda não sei / Escolher depois
                      </option>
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
                  <label htmlFor="cadastro-crefito">CREFITO (opcional)</label>
                  <input
                    id="cadastro-crefito"
                    type="text"
                    value={crefito}
                    onChange={(e) => setCrefito(e.target.value)}
                    placeholder="Ex.: CREFITO-4 00000-F"
                  />
                </div>
              )}

              <div className="field field-full">
                <label htmlFor="cadastro-telefone">
                  {tipoPerfil === 'fisioterapeuta'
                    ? 'WhatsApp de atendimento (opcional)'
                    : 'Telefone (opcional)'}
                </label>
                <input
                  id="cadastro-telefone"
                  type="tel"
                  value={telefone}
                  onChange={(e) => setTelefone(e.target.value)}
                  placeholder="Ex.: (35) 99999-9999"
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
              placeholder="seu-email@exemplo.com"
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
              placeholder={
                modo === 'cadastro' ? 'Mínimo de 6 caracteres' : '••••••••'
              }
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
                ? modo === 'login'
                  ? 'Entrando...'
                  : 'Criando conta...'
                : modo === 'login'
                  ? 'Entrar'
                  : 'Criar Conta'}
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
              Ver Mural da Clínica (área pública)
            </button>
          </div>
        )}
      </div>
    </section>
  );
}