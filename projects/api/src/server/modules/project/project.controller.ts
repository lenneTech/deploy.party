import {Controller, Get, Param, Post, Res, UploadedFile, UseInterceptors} from "@nestjs/common";
import {ProjectService} from "./project.service";
import {ApiOperation, ApiResponse} from "@nestjs/swagger";
import {User} from "../user/user.model";
import {CurrentUser, getStringIds, RoleEnum, Roles} from "@lenne.tech/nest-server";
import {FileInterceptor} from "@nestjs/platform-express";
import {DeployRoleEnum} from "../../common/enums/deploy-role.enum";
import {UPLOAD_LIMITS} from "../../common/helpers/upload-limits.helper";

// Without a role the global RolesGuard lets requests through without a token (SEC-57): the template contains
// env, basicAuth and customDockerfile, and importing one creates a project. Same role as createProject.
@Roles(RoleEnum.ADMIN)
@Controller('project')
export class ProjectController {
  constructor(
    private projectService: ProjectService,
  ) {}

  // The UI offers the template download to every role except viewer. Owner and maintainer keep it: they already read
  // the same project data via the getProject query. The roles add to the ADMIN of the class.
  @Roles(DeployRoleEnum.OWNER, DeployRoleEnum.MAINTAINER)
  @Get(':projectId/download-template')
  @ApiOperation({
    summary: 'Download project template',
    description: 'Download the template of a project',
  })
  @ApiResponse({
    status: 200,
    description: 'Project template downloaded successfully',
  })
  async downloadProjectTemplate(@Param('projectId') projectId: string, @CurrentUser() currentUser: User,@Res() res: any) {
    const config = await this.projectService.downloadProjectTemplate(getStringIds(projectId), {currentUser});
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=${projectId}.json`);
    res.send(config);
  }

  @Post('upload-template')
  @UseInterceptors(FileInterceptor('file', { limits: UPLOAD_LIMITS }))
  @ApiOperation({
    summary: 'Upload project template',
    description: 'Upload the template of a project',
  })
  @ApiResponse({
    status: 200,
    description: 'Project template uploaded successfully',
  })
  async uploadProjectTemplate(@UploadedFile() file: any, @CurrentUser() currentUser: User, @Res() res: any) {
    const configObject = JSON.parse(file.buffer.toString());
    const project = await this.projectService.importProjectTemplate(configObject, {currentUser});
    res.status(200).send(!!project);
    return !!project;
  }
}
