# Sentinela

Monitoramento de disponibilidade de sites, com verificações HTTP realizadas no servidor, histórico e registro automático de incidentes. Interface em português, responsiva, com tema escuro.

## Executar

Requer **Node.js 22.13 ou superior**. Não precisa executar `npm install`: o projeto usa apenas módulos nativos, incluindo SQLite.

```sh
npm start
```

Abra **http://localhost:3100**. Para explorar sem consultar sites reais, clique em **Carregar demonstração**. Os exemplos são identificados e começam pausados. Para uso real, cadastre uma URL pública que você tem autorização para monitorar.

## Funcionalidades

- Monitores com intervalos de 1, 5, 15, 30 ou 60 minutos.
- Verificação manual, pausa e retomada.
- Código HTTP, latência e disponibilidade baseada nas amostras das últimas 24 horas.
- Abertura de incidente na primeira falha, sem duplicar falhas consecutivas; fechamento ao recuperar.
- Histórico de verificações por 30 dias e exportação CSV de até 10 mil verificações recentes.
- Dados reais persistidos em SQLite; demonstração simulada, separada do monitoramento real por pausa inicial.
- Senha opcional para o workspace, obrigatória ao expor o servidor na rede.

## Configuração

Copie `.env.example` para `.env`. O script de inicialização lê o arquivo automaticamente.

| Variável | Padrão / finalidade |
| --- | --- |
| `HOST` | `127.0.0.1`, acesso local |
| `PORT` | `3100` |
| `DATA_DIR` | `data`, pasta persistente do SQLite |
| `APP_PASSWORD` | Senha do workspace; vazia somente em acesso local |
| `SESSION_SECRET` | Segredo opcional de sessão; se vazio, muda a cada reinício |
| `COOKIE_SECURE` | `true` quando servido por HTTPS |

Para disponibilizar a uma equipe, configure uma senha forte, um segredo aleatório com pelo menos 32 caracteres, `HOST=0.0.0.0` e HTTPS por proxy reverso. Uma instância representa um workspace; não há contas individuais ou permissões por usuário. Nunca versione `.env` ou a pasta `data`.

## Segurança e limites

Requisições usam somente HTTP/HTTPS nas portas 80/443. A resolução DNS bloqueia endereços privados e reservados, valida todas as respostas e fixa o IP validado na conexão. Redirecionamentos passam pela mesma validação. São permitidos no máximo 3 redirecionamentos e 10 segundos por etapa. Uma instância aceita até 30 monitores, com verificações agendadas em grupos de 3. Verificações manuais têm intervalo mínimo de 15 segundos por monitor.

HTTP 200–399 representa disponibilidade; HTTP 400–599 e erros de rede representam falha. A medição não testa login, checkout ou conteúdo da página. A porcentagem é amostral, não uma garantia de SLA. O agendador funciona apenas enquanto o processo Node está rodando. Alertas são exibidos no painel; e-mail, SMS e notificações com o aplicativo fechado não estão implementados.

## Testes

```sh
npm test
```

Os testes cobrem bloqueio de redes privadas, DNS misto, classificação HTTP, ciclo de incidentes, agendamento, login e origem das requisições. Usam serviços simulados e SQLite em memória, sem depender da internet.

## Estrutura e operação

`checker.mjs`: resolução e verificação HTTP. `store.mjs`: persistência e incidentes. `http.mjs`: HTTP, sessão e exportação. `server.mjs`: API e agendador. `public/`: interface sem framework. `test/`: regras e integração.

Pare o servidor antes de copiar a pasta `data` para um backup consistente. Use disco persistente na hospedagem. Para monitoramento contínuo, mantenha o processo ativo com o gerenciador de serviços do seu servidor.

Os testes de API executam os handlers HTTP reais em processo, sem abrir conexões de rede. Para validar a interface e o transporte HTTP no seu ambiente, inicie o aplicativo e percorra o fluxo no navegador.
