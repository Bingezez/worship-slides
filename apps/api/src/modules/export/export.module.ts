import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { ExportRequestZ, type ExportFormat, type ExportJob, type ExportStatus } from '@ws/shared';
import type { z } from 'zod';
import type { AuthContext } from '../../common/context';
import { PrismaService, QueueService } from '../../common/core.module';
import { Auth } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';
import { MediaModule, MediaService } from '../media/media.module';

const DOWNLOAD_TTL_SECONDS = 3600;
type JobId = { jobId: string };
type Body_ = z.infer<typeof ExportRequestZ>;

@Injectable()
export class ExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly media: MediaService,
  ) {}

  async setlist(teamId: string, setlistId: string, format: ExportFormat): Promise<JobId> {
    const setlist = await this.prisma.setlist.findFirst({ where: { id: setlistId, teamId } });
    if (!setlist) throw new NotFoundException('Сетліст не знайдено');
    return this.enqueue(teamId, format, { setlistId });
  }

  async song(teamId: string, songId: string, format: ExportFormat): Promise<JobId> {
    const song = await this.prisma.song.findFirst({ where: { id: songId, teamId } });
    if (!song) throw new NotFoundException('Пісню не знайдено');
    return this.enqueue(teamId, format, { songId });
  }

  async job(teamId: string, id: string): Promise<ExportJob> {
    const job = await this.prisma.exportJob.findFirst({ where: { id, teamId } });
    if (!job) throw new NotFoundException('Завдання не знайдено');
    const ready = job.status === 'done' && job.fileKey && job.fileName;
    return {
      id: job.id,
      format: job.format as ExportFormat,
      status: job.status as ExportStatus,
      fileName: job.fileName,
      // Посилання чинне 1 годину.
      downloadUrl: ready
        ? this.media.signedFileUrl(job.fileKey!, job.fileName!, DOWNLOAD_TTL_SECONDS)
        : null,
      error: job.error,
      createdAt: job.createdAt.toISOString(),
    };
  }

  private async enqueue(
    teamId: string,
    format: ExportFormat,
    target: { setlistId: string } | { songId: string },
  ): Promise<JobId> {
    const job = await this.prisma.exportJob.create({
      data: { teamId, format, target, status: 'queued' },
    });
    const queue = format === 'pptx' ? this.queues.exportPptx : this.queues.exportPdf;
    await queue.add(`export-${format}`, { exportJobId: job.id });
    return { jobId: job.id };
  }
}

@Controller('export')
export class ExportController {
  constructor(private readonly exports: ExportService) {}

  @Post('setlist/:id')
  setlist(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(ExportRequestZ)) body: Body_,
  ): Promise<JobId> {
    return this.exports.setlist(auth.teamId, id, body.format);
  }

  @Post('song/:id')
  song(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(ExportRequestZ)) body: Body_,
  ): Promise<JobId> {
    return this.exports.song(auth.teamId, id, body.format);
  }

  @Get('jobs/:id')
  job(@Auth() auth: AuthContext, @Param('id') id: string): Promise<ExportJob> {
    return this.exports.job(auth.teamId, id);
  }
}

@Module({ imports: [MediaModule], controllers: [ExportController], providers: [ExportService] })
export class ExportModule {}
