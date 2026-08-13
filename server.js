// server.js
const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

// Conexão com o Banco de Dados PostgreSQL
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://usuario:senha@localhost:5432/padaria_nacional'
});

// Rota para RECEBER a pesquisa do cliente
app.post('/api/v1/pesquisa', async (req, res) => {
  const { atendimento, produtos, nps, pontos_fortes, criticas_sugestoes, cliente } = req.body;

  try {
    let clienteId = null;

    // 1. Salvar ou atualizar dados do cliente (se fornecido)
    if (cliente && cliente.whatsapp) {
      const clienteRes = await pool.query(
        `INSERT INTO clientes (nome, whatsapp, aceita_marketing)
         VALUES ($1, $2, $3)
         ON CONFLICT (whatsapp) DO UPDATE SET nome = EXCLUDED.nome
         RETURNING id`,
        [cliente.nome, cliente.whatsapp, cliente.aceita_marketing || false]
      );
      clienteId = clienteRes.rows[0].id;
    }

    // 2. Salvar a resposta da pesquisa
    const pesquisaRes = await pool.query(
      `INSERT INTO respostas_pesquisa 
       (cliente_id, nota_atendimento, nota_produtos, nps_score, pontos_fortes, criticas_sugestoes)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [clienteId, atendimento, produtos, nps, JSON.stringify(pontos_fortes), criticas_sugestoes]
    );

    const respostaId = pesquisaRes.rows[0].id;

    // 3. REGRA DE NEGÓCIO: Se a nota for baixa (<= 2 no atendimento ou <= 6 no NPS), gera alerta
    if (atendimento <= 2 || nps <= 6) {
      await pool.query(
        `INSERT INTO alertas_gerente (resposta_id, tipo_alerta)
         VALUES ($1, $2)`,
        [respostaId, atendimento <= 2 ? 'ATENDIMENTO_RUIM' : 'NPS_DETRATOR']
      );
      console.log(`⚠️ ALERTA GERENTE: Nova insatisfação registrada (ID: ${respostaId})`);
    }

    // 4. Se o cliente deu nota alta, sugere deixar avaliação no Google
    const redirecionarGoogle = nps >= 9;

    return res.status(201).json({
      sucesso: true,
      mensagem: "Pesquisa enviada com sucesso!",
      redirecionar_google_maps: redirecionarGoogle
    });

  } catch (err) {
    console.error("Erro ao salvar pesquisa:", err);
    return res.status(500).json({ sucesso: false, erro: "Erro interno no servidor." });
  }
});

// Rota para o Dashboard do Gerente (Métricas)
app.get('/api/v1/admin/dashboard/metricas', async (req, res) => {
  try {
    const totalRes = await pool.query('SELECT COUNT(*) FROM respostas_pesquisa');
    const mediaAtendRes = await pool.query('SELECT AVG(nota_atendimento) FROM respostas_pesquisa');
    const mediaProdRes = await pool.query('SELECT AVG(nota_produtos) FROM respostas_pesquisa');
    const npsRes = await pool.query('SELECT AVG(nps_score) FROM respostas_pesquisa');

    res.json({
      total_respostas: parseInt(totalRes.rows[0].count) || 0,
      media_atendimento: parseFloat(mediaAtendRes.rows[0].avg || 0).toFixed(1),
      media_produtos: parseFloat(mediaProdRes.rows[0].avg || 0).toFixed(1),
      nps: {
        score: Math.round((parseFloat(npsRes.rows[0].avg || 0) / 10) * 100)
      }
    });
  } catch (err) {
    res.status(500).json({ erro: "Erro ao buscar métricas" });
  }
});

app.listen(3000, () => console.log('🚀 Servidor da Padaria Nacional rodando na porta 3000'));