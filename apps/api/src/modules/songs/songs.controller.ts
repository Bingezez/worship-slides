import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ResplitZ,
  SongCreateZ,
  SongUpdateZ,
  type Resplit,
  type Song,
  type SongCreate,
  type SongList,
  type SongUpdate,
} from '@ws/shared';
import type { AuthContext } from '../../common/context';
import { Auth, EDITORS, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';
import { SongsService } from './songs.service';

@Controller('songs')
export class SongsController {
  constructor(private readonly songs: SongsService) {}

  @Get()
  list(
    @Auth() auth: AuthContext,
    @Query('q') q?: string,
    @Query('tag') tag?: string,
    @Query('page') page?: string,
  ): Promise<SongList> {
    return this.songs.list(auth.teamId, { q, tag, page: Number(page) || 1 });
  }

  @Get(':id')
  get(@Auth() auth: AuthContext, @Param('id') id: string): Promise<Song> {
    return this.songs.get(auth.teamId, id);
  }

  @Roles(...EDITORS)
  @Post()
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(SongCreateZ)) body: SongCreate,
  ): Promise<Song> {
    return this.songs.create(auth.teamId, body);
  }

  @Roles(...EDITORS)
  @Patch(':id')
  update(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(SongUpdateZ)) body: SongUpdate,
  ): Promise<Song> {
    return this.songs.update(auth.teamId, id, body);
  }

  @Roles(...EDITORS)
  @Delete(':id')
  @HttpCode(204)
  remove(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.songs.remove(auth.teamId, id);
  }

  @Roles(...EDITORS)
  @Post(':id/resplit')
  @HttpCode(200)
  resplit(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(ResplitZ)) body: Resplit,
  ): Promise<Song> {
    return this.songs.resplit(auth.teamId, id, body);
  }
}
