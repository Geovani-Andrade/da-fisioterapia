import { useState, type FormEvent } from 'react';
import { supabase } from '../services/supabase';

interface LoginViewProps {
  onAcessarPublico?: () => void;
}

export function LoginView({ onAcessarPublico }: LoginViewProps) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !senha) return;

    try {
      setCarregando(true);
      setErro(null);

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
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Falha inesperada ao fazer login.',
      );
    } finally {
      setCarregando(false);
    }
  }

  return (
    <section>
      <h2>Acesso à Área Clínica</h2>

      {erro && (
        <div className="alert-error" role="alert">
          {erro}
        </div>
      )}

      <div className="card" style={{ maxWidth: '440px' }}>
        <h3>Entrar no DA Fisioterapia</h3>
        <p style={{ marginBottom: '14px' }}>
          Use seu e-mail e senha cadastrados para acessar pacientes, agenda,
          financeiro, WhatsApp e notas fiscais.
        </p>

        <form onSubmit={handleSubmit} className="form-grid">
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
              placeholder="••••••••"
              required
            />
          </div>

          <div className="field field-full">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={carregando}
            >
              {carregando ? 'Entrando...' : 'Entrar'}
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
              Ver Newsletter, Eventos e Cursos (área pública)
            </button>
          </div>
        )}
      </div>
    </section>
  );
}