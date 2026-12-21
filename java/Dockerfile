# mopeio-2020 — Java 2020-protocol game server (io.mope2020.server.p2020.Main2020). Build context = repository root:
#   docker build -f java/Dockerfile -t mopeio-2020-java .      docker run -p 8021:8021 -e PORT=8021 mopeio-2020-java
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY java java
RUN cd java && mvn -q -B -DskipTests package -pl server -am
FROM eclipse-temurin:21-jre
ENV REPO_ROOT=/app PORT=8021 HOST=0.0.0.0
WORKDIR /app
RUN useradd -r -u 10001 -m mope
# the game data files are read from the repo root (food/*.json, shared/data/*.json, gameplay/, animals/, abilities/, world-generation/ data)
COPY PROGRESS.md PROGRESS.md
COPY shared shared
COPY animals animals
COPY abilities abilities
COPY food food
COPY gameplay gameplay
COPY world-generation world-generation
COPY --from=build /src/java/server/target/server-0.1.0.jar server.jar
USER mope
EXPOSE 8021
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-cp", "/app/server.jar", "io.mope2020.server.p2020.Main2020"]
