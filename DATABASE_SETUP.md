# Configuração do banco e do painel

O site usa Supabase (PostgreSQL + Auth). A migration cria os serviços, horários de funcionamento, clientes, agendamentos e a conta de autorização do proprietário.

## 1. Criar o projeto Supabase

1. Crie um projeto em [supabase.com/dashboard](https://supabase.com/dashboard). A região de São Paulo reduz a latência para a barbearia.
2. No painel, abra **SQL Editor → New query**.
3. No SQL Editor, execute as migrations na ordem indicada: primeiro `supabase/migrations/202611290001_initial_barbershop.sql` e, depois, `supabase/migrations/202612130001_admin_schedule_history.sql`.
4. Em **Project Settings → API**, copie o Project URL e a publishable key.

## 2. Conectar o site local


Copie `.env.example` para `.env.local` e substitua os dois valores pelas credenciais do projeto. A chave é a **publishable key** (`sb_publishable_...`) ou, em projetos antigos, a chave `anon`. Não coloque `service_role` nem uma secret key no `.env.local` ou no navegador.

```powershell
Copy-Item .env.example .env.local
npm run dev
```

## 3. Criar o acesso do proprietário

1. Em **Authentication → Users**, crie o usuário do proprietário com e-mail e senha forte. O cadastro público de usuários não é usado pelo site.
2. No SQL Editor, associe somente esse usuário ao papel de administrador, trocando o e-mail:

```sql
insert into public.barber_admins (user_id)
select id from auth.users where lower(email) = lower('dono@barbearia.com')
on conflict (user_id) do nothing;
```

3. Acesse `/admin/login` no site e entre com esse e-mail e senha.

## O que o sistema faz

- O formulário consulta horários livres no banco e cria uma reserva com status **Aguardando**.
- O banco serializa a reserva por barbeiro/data e rejeita conflitos de horário, inclusive quando duas pessoas tentam reservar ao mesmo tempo.
- O proprietário vê os próximos atendimentos em `/admin`, confirma, cancela ou conclui reservas e pode reagendá-las.
- Em `/admin/clientes`, o proprietário pode consultar e corrigir nomes e telefones.
- Visitantes não conseguem consultar a lista de clientes nem os agendamentos. O painel valida a sessão e o banco aplica RLS.
- O cliente é identificado pelo telefone normalizado e seus dados não são atualizados por novos envios públicos.

## 4. Conectar ao Vercel

No projeto Vercel, abra **Settings → Environment Variables** e adicione `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` em Production e Preview. Faça um novo deploy depois de salvar as variáveis.

O horário inicial configurado na migration é de segunda a sábado, das 09h às 20h, com intervalos de 30 minutos. Ajuste `business_hours` no Supabase se o expediente real for diferente. O formulário não envia notificações por e-mail ou WhatsApp; o proprietário administra as reservas pelo painel.

## Atualização do painel: horários fixos e histórico

Para um banco já configurado, execute `supabase/migrations/202612130001_admin_schedule_history.sql` no **SQL Editor** depois da migration inicial. Em um projeto novo, execute as migrations em ordem, primeiro `202611290001_initial_barbershop.sql` e depois `202612130001_admin_schedule_history.sql`.

O painel em `/admin/horarios` permite ajustar os dias e o expediente semanal, cadastrar clientes fixos com serviço, barbeiro, dia e hora recorrentes, e pausar ou reativar esses horários. Uma reserva fixa ativa bloqueia o intervalo correspondente para os agendamentos públicos. O banco impede sobreposições com reservas já existentes e impede mudanças no expediente que invalidariam horários futuros.

O painel em `/admin/historico` mostra os registros de criação, mudança de status e reagendamento. O banco grava esses eventos automaticamente e mantém dados resumidos do cliente e do serviço mesmo se o cadastro original mudar. A tabela de histórico é acessível somente ao administrador.

A migration cria o esquema e as regras no Supabase, mas não cria por si só um projeto Supabase hospedado nem configura as variáveis de ambiente. Siga os passos de criação do projeto e conexão acima.

No momento de aplicar a segunda migration, os agendamentos que já existirem recebem um registro inicial com o estado atual. Alterações de status e reagendamentos feitos antes da ativação do histórico não podem ser reconstruídos retroativamente.
