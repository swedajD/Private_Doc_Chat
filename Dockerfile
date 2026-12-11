FROM node:22-alpine AS web-build
WORKDIR /src/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api-build
WORKDIR /src
COPY src/PrivateDocChat.Api/PrivateDocChat.Api.csproj src/PrivateDocChat.Api/
RUN dotnet restore src/PrivateDocChat.Api/PrivateDocChat.Api.csproj
COPY src/PrivateDocChat.Api/ src/PrivateDocChat.Api/
RUN dotnet publish src/PrivateDocChat.Api/PrivateDocChat.Api.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=api-build /app/publish ./
COPY --from=web-build /src/client/dist ./wwwroot
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "exec dotnet PrivateDocChat.Api.dll --urls http://0.0.0.0:${PORT:-8080}"]
