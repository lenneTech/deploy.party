import { Container } from "../../../container.model";
import envConfig from "../../../../../../config.env";
import { directusDatabase } from "../../../../../common/helpers/directus-database.helper";

export function getDirectus(container: Container): string {
  const database = directusDatabase(container);
  // Additional networks configuration
  const additionalNetworks = container.additionalNetworks || [];
  const extraNetworkDefinitions = additionalNetworks
    .map(n => `      ${n}:\n        external: true`)
    .join('\n');
  const extraNetworkConnections = additionalNetworks
    .map(n => `          - ${n}`)
    .join('\n');

  return `
    networks:
      traefik-public:
        external: true
      deploy-party:
        external: true
      directus-internal:
        driver: overlay
${extraNetworkDefinitions ? '\n' + extraNetworkDefinitions : ''}

    services:
      database:
        image: ${database.image}
        # Required when running on platform other than amd64, like Apple M1/M2:
        # platform: linux/amd64
        volumes:
          - ${database.volume}:/var/lib/postgresql/data
        environment:
          POSTGRES_USER: "directus"
          POSTGRES_PASSWORD: ${database.password}
          POSTGRES_DB: "directus"
        networks:
          - directus-internal

      cache:
        image: ${database.cacheImage}
        networks:
          - directus-internal

      directus:
        image: directus/directus:${container.buildImage || 'latest'}
        volumes:
          - uploads:/directus/uploads
          # Load host-provided extensions from the project's extensions folder.
          # Absolute path (Swarm bind mounts require it). Swarm does NOT create a
          # missing bind source (it rejects the task), so createDockerComposeFile()
          # mkdir's this folder before deploy. Empty folder = no extensions =
          # unchanged behaviour. To let the Directus Marketplace write installs
          # here, chown the folder to 1000:1000 (the directus container user).
          - ${envConfig.projectsDir}/${container.id}/extensions:/directus/extensions
        depends_on:
          - cache
          - database
        env_file:
          - .env
        networks:
          - traefik-public
          - directus-internal
          - deploy-party
${extraNetworkConnections ? extraNetworkConnections + '\n' : ''}
        labels:
          - deploy.party.id=${container.id}
        deploy:
          placement:
            constraints:
              - node.labels.traefik-public.traefik-public-certificates == true
          update_config:
            order: start-first
            failure_action: rollback
            delay: 10s
          rollback_config:
            parallelism: 0
            order: stop-first
          restart_policy:
            condition: any
            max_attempts: 3
            window: 120s
          labels:
            - deploy.party.id=${container.id}
            - traefik.enable=true
            - traefik.docker.network=traefik-public
            - traefik.constraint-label=traefik-public
            - traefik.http.routers.${container.id}-http.rule=Host(\`${container.url}\`)
            - traefik.http.routers.${container.id}-http.entrypoints=http
            - traefik.http.routers.${container.id}-http.middlewares=https-redirect@swarm
            - traefik.http.routers.${container.id}-https.rule=Host(\`${container.url}\`)
            - traefik.http.routers.${container.id}-https.entrypoints=https
            - traefik.http.routers.${container.id}-https.tls=true
            - traefik.http.routers.${container.id}-https.tls.certresolver=le
            - traefik.http.services.${container.id}.loadbalancer.server.port=8055

    volumes:
      uploads:
      ${database.volume}:
      `
}
