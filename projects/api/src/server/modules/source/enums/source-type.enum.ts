import { registerEnumType } from "@nestjs/graphql";

export enum SourceType {
    GITLAB = "GITLAB",
    GITHUB = "GITHUB",
    /** Any Git server reachable over SSH with a key, for example a GitLab closed to everything but SSH */
    SSH = "SSH"
}

registerEnumType(SourceType, {
  name: 'SourceType',
  description: 'Type of Source',
});
