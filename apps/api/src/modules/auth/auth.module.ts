import { Global, Module } from '@nestjs/common';
import { AuthController, TeamController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionsService } from './sessions.service';

@Global()
@Module({
  controllers: [AuthController, TeamController],
  providers: [AuthService, SessionsService],
  exports: [SessionsService],
})
export class AuthModule {}
