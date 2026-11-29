# Publicar no Vercel

Este projeto usa Next.js e pode ser implantado no Vercel sem adaptadores adicionais.

## Antes da primeira publicação

1. Envie o repositório `barbearia` para a sua conta GitHub.
2. Entre em [vercel.com/new](https://vercel.com/new) e conecte sua conta GitHub, se necessário.
3. Escolha **Import Git Repository** e selecione `barbearia`.
4. Na configuração do projeto, confirme:
   - **Framework Preset:** Next.js
   - **Root Directory:** `./`
   - **Build Command:** `npm run build` (detecção automática)
   - **Install Command:** `npm install` (detecção automática)
   - **Output Directory:** padrão do Next.js
5. Clique em **Deploy**. O Vercel fornecerá uma URL `*.vercel.app` quando o deploy terminar.

Não há variáveis de ambiente necessárias para a versão atual.

## Atualizações futuras

Depois de importar o projeto uma vez, cada push para a branch principal gera um novo deploy de produção. Pushes para outras branches podem gerar previews para revisão.

## Domínio próprio

No projeto Vercel, abra **Settings → Domains**, adicione o domínio e configure os registros DNS mostrados pelo Vercel no provedor onde o domínio foi registrado.

## Checklist antes de divulgar

- Atualize o horário demonstrativo em `src/components/BarberSite.tsx`.
- Conecte o formulário de reserva a um serviço real de agendamento, WhatsApp ou backend.
- Confira preços, duração e disponibilidade com a barbearia.
- Revise a localização exibida no Google Maps.
- Confira o deploy de produção em desktop e celular.
