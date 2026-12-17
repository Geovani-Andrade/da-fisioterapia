import { createClient } from "npm:@supabase/supabase-js@2";

const VERIFY_TOKEN = Deno.env.get("WHATSAPP_VERIFY_TOKEN") ?? "";
const WHATSAPP_TOKEN = Deno.env.get("WHATSAPP_TOKEN") ?? "";
const PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const NUMEROS_AUTORIZADOS = ["553598549075"];

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

async function enviarMensagemWhatsApp(to: string, body: string) {
  console.log(`[RESPOSTA -> ${to}]:\n${body}`);

  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    console.warn("Credenciais do WhatsApp não configuradas.");
    return;
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: { body },
        }),
      }
    );

    const data = await res.json();
    if (!res.ok) {
      console.error("Erro ao enviar mensagem no WhatsApp:", data);
    }
  } catch (err) {
    console.error("Exceção ao enviar mensagem no WhatsApp:", err);
  }
}

function parseDataBR(dataStr?: string): { dia: string; mes: string; ano: string } {
  if (!dataStr) {
    const hoje = new Date();
    const partes = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(hoje).split("/");
    return { dia: partes[0], mes: partes[1], ano: partes[2] };
  }

  const [diaRaw, mesRaw, anoRaw] = dataStr.split("/");
  const ano = anoRaw
    ? anoRaw.length === 2
      ? `20${anoRaw}`
      : anoRaw
    : String(new Date().getFullYear());

  return {
    dia: diaRaw.padStart(2, "0"),
    mes: mesRaw.padStart(2, "0"),
    ano,
  };
}

function formatarHoraBR(isoString: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(isoString));
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  // 1. Verificação do Webhook da Meta (GET)
  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    if (mode === "subscribe" && token === VERIFY_TOKEN) {
      console.log("Webhook verificado com sucesso!");
      return new Response(challenge, { status: 200 });
    }
    return new Response("Forbidden", { status: 403 });
  }

  // 2. Recebimento de eventos do WhatsApp (POST)
  if (req.method === "POST") {
    try {
      const payload = await req.json();
      const message = payload.entry?.[0]?.changes?.[0]?.value?.messages?.[0];

      if (!message || message.type !== "text") {
        return new Response("OK", { status: 200 });
      }

      const from: string = message.from;
      const text: string = (message.text?.body ?? "").trim();

      console.log(`Mensagem recebida de ${from}: "${text}"`);

      if (!NUMEROS_AUTORIZADOS.includes(from)) {
        console.log(`Número não autorizado: ${from}`);
        return new Response("OK", { status: 200 });
      }

      // -------------------------------------------------------------
      // COMANDO 1: CADASTRAR PACIENTE
      // -------------------------------------------------------------
      const cadastrarMatch = text.match(
        /^cadastrar\s+(.+?)\s+telefone\s+([\d\s()+-]+)\s+valor\s+([\d.,]+)(?:\s+(domiciliar|clinica))?/i
      );

      if (cadastrarMatch) {
        const nomeCompleto = cadastrarMatch[1].trim();
        const telefone = cadastrarMatch[2].replace(/\D/g, "");
        const valorSessao = parseFloat(cadastrarMatch[3].replace(",", "."));
        const tipoAtendimento = cadastrarMatch[4]
          ? cadastrarMatch[4].toLowerCase()
          : "clinica";

        const { error } = await supabase.from("pacientes").insert({
          nome_completo: nomeCompleto,
          telefone,
          valor_sessao: valorSessao,
          tipo_atendimento: tipoAtendimento,
        });

        if (error) {
          console.error("Erro ao inserir paciente:", error);
          await enviarMensagemWhatsApp(
            from,
            `❌ Erro ao cadastrar ${nomeCompleto}: ${error.message}`
          );
        } else {
          await enviarMensagemWhatsApp(
            from,
            `✅ Paciente cadastrado!\nNome: ${nomeCompleto}\nTelefone: ${telefone}\nValor: R$ ${valorSessao.toFixed(2)}\nTipo: ${tipoAtendimento}`
          );
        }

        return new Response("OK", { status: 200 });
      }

      // -------------------------------------------------------------
      // COMANDO 2: AGENDAR ATENDIMENTO
      // -------------------------------------------------------------
      const agendarMatch = text.match(
        /^agendar\s+(.+?)\s+(?:dia\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s+(?:hora\s+|as\s+|às\s+)?(\d{1,2}:\d{2})/i
      );

      if (agendarMatch) {
        const nomePaciente = agendarMatch[1].trim();
        const { dia, mes, ano } = parseDataBR(agendarMatch[2]);
        const horaStr = agendarMatch[3];

        const dataHoraIso = `${ano}-${mes}-${dia}T${horaStr}:00-03:00`;

        const { data: paciente, error: erroPaciente } = await supabase
          .from("pacientes")
          .select("id, nome_completo, tipo_atendimento")
          .ilike("nome_completo", `%${nomePaciente}%`)
          .limit(1)
          .single();

        if (erroPaciente || !paciente) {
          await enviarMensagemWhatsApp(
            from,
            `❌ Paciente "${nomePaciente}" não encontrado.`
          );
          return new Response("OK", { status: 200 });
        }

        const { error: erroAgenda } = await supabase
          .from("atendimentos")
          .insert({
            paciente_id: paciente.id,
            data_hora: dataHoraIso,
            duracao_minutos: 50,
            tipo_atendimento: paciente.tipo_atendimento ?? "domiciliar",
          });

        if (erroAgenda) {
          console.error("Erro ao agendar:", erroAgenda);
          await enviarMensagemWhatsApp(
            from,
            `❌ Erro ao agendar para ${paciente.nome_completo}: ${erroAgenda.message}`
          );
        } else {
          await enviarMensagemWhatsApp(
            from,
            `✅ Atendimento agendado!\nPaciente: ${paciente.nome_completo}\nData: ${dia}/${mes}/${ano}\nHora: ${horaStr}\nDuração: 50 min`
          );
        }

        return new Response("OK", { status: 200 });
      }

      // -------------------------------------------------------------
      // COMANDO 3: LISTAR ATENDIMENTOS DO DIA
      // Ex: "listar" | "agenda" | "listar 22/12" | "agenda dia 22/12/2026"
      // -------------------------------------------------------------
      const listarMatch = text.match(
        /^(?:listar|agenda)(?:\s+(?:dia\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?))?$/i
      );

      if (listarMatch) {
        const { dia, mes, ano } = parseDataBR(listarMatch[1]);
        const inicioDia = `${ano}-${mes}-${dia}T00:00:00-03:00`;
        const fimDia = `${ano}-${mes}-${dia}T23:59:59-03:00`;

        const { data: atendimentos, error: erroLista } = await supabase
          .from("atendimentos")
          .select("id, data_hora, tipo_atendimento, pacientes(nome_completo)")
          .gte("data_hora", inicioDia)
          .lte("data_hora", fimDia)
          .order("data_hora", { ascending: true });

        if (erroLista) {
          console.error("Erro ao listar agenda:", erroLista);
          await enviarMensagemWhatsApp(
            from,
            `❌ Erro ao consultar agenda: ${erroLista.message}`
          );
          return new Response("OK", { status: 200 });
        }

        if (!atendimentos || atendimentos.length === 0) {
          await enviarMensagemWhatsApp(
            from,
            `📅 Nenhum atendimento agendado para ${dia}/${mes}/${ano}.`
          );
          return new Response("OK", { status: 200 });
        }

        const linhas = atendimentos.map((item: any) => {
          const hora = formatarHoraBR(item.data_hora);
          const nome = item.pacientes?.nome_completo ?? "Paciente";
          return `• ${hora} — ${nome} (${item.tipo_atendimento})`;
        });

        await enviarMensagemWhatsApp(
          from,
          `📅 Agenda de ${dia}/${mes}/${ano}:\n${linhas.join("\n")}`
        );

        return new Response("OK", { status: 200 });
      }

      // -------------------------------------------------------------
      // COMANDO 4: CANCELAR ATENDIMENTO
      // Ex: "cancelar Maria Souza dia 22/12"
      // Ex: "cancelar Maria Souza dia 22/12 hora 14:00"
      // -------------------------------------------------------------
      const cancelarMatch = text.match(
        /^cancelar\s+(.+?)\s+(?:dia\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(?:hora\s+|as\s+|às\s+)?(\d{1,2}:\d{2}))?/i
      );

      if (cancelarMatch) {
        const nomePaciente = cancelarMatch[1].trim();
        const { dia, mes, ano } = parseDataBR(cancelarMatch[2]);
        const horaStr = cancelarMatch[3];

        const { data: paciente, error: erroPaciente } = await supabase
          .from("pacientes")
          .select("id, nome_completo")
          .ilike("nome_completo", `%${nomePaciente}%`)
          .limit(1)
          .single();

        if (erroPaciente || !paciente) {
          await enviarMensagemWhatsApp(
            from,
            `❌ Paciente "${nomePaciente}" não encontrado.`
          );
          return new Response("OK", { status: 200 });
        }

        let query = supabase
          .from("atendimentos")
          .delete()
          .eq("paciente_id", paciente.id);

        if (horaStr) {
          const dataHoraExata = `${ano}-${mes}-${dia}T${horaStr}:00-03:00`;
          query = query.eq("data_hora", dataHoraExata);
        } else {
          query = query
            .gte("data_hora", `${ano}-${mes}-${dia}T00:00:00-03:00`)
            .lte("data_hora", `${ano}-${mes}-${dia}T23:59:59-03:00`);
        }

        const { data: removidos, error: erroDelete } = await query.select();

        if (erroDelete) {
          console.error("Erro ao cancelar:", erroDelete);
          await enviarMensagemWhatsApp(
            from,
            `❌ Erro ao cancelar: ${erroDelete.message}`
          );
        } else if (!removidos || removidos.length === 0) {
          await enviarMensagemWhatsApp(
            from,
            `⚠️ Nenhum atendimento encontrado para ${paciente.nome_completo} em ${dia}/${mes}/${ano}${horaStr ? ` às ${horaStr}` : ""}.`
          );
        } else {
          await enviarMensagemWhatsApp(
            from,
            `🗑️ Cancelado com sucesso!\n${removidos.length} atendimento(s) de ${paciente.nome_completo} em ${dia}/${mes}/${ano}${horaStr ? ` às ${horaStr}` : ""}.`
          );
        }

        return new Response("OK", { status: 200 });
      }

      // Comando não reconhecido
      await enviarMensagemWhatsApp(
        from,
        "Comandos disponíveis:\n• cadastrar Nome telefone NUMERO valor VALOR\n• agendar Nome dia DD/MM hora HH:MM\n• listar [DD/MM]\n• cancelar Nome dia DD/MM [hora HH:MM]"
      );

      return new Response("OK", { status: 200 });
    } catch (err) {
      console.error("Erro ao processar webhook:", err);
      return new Response("Internal Server Error", { status: 500 });
    }
  }

  return new Response("Method Not Allowed", { status: 405 });
});