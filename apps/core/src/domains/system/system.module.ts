import { Module } from '@nestjs/common';
import { BackupController } from './api/backup.controller';
import { ConsoleController } from './api/console.controller';
import { DriveController } from './api/drive.controller';
import { PackageController } from './api/package.controller';
import { OutpostNameController } from './api/outpost-name.controller';
import { SshController } from './api/ssh.controller';
import { StorageController } from './api/storage.controller';
import { SystemController } from './api/system.controller';
import { BackupService } from './application/backup.service';
import { CollectorService } from './application/collector.service';
import { DriveService } from './application/drive.service';
import { HistoryService } from './application/history.service';
import { InternetService } from './application/internet.service';
import { PackageService } from './application/package.service';
import { UpdateService } from './application/update.service';
import { ConsoleStore } from './infrastructure/console.store';
import { SshStore } from './infrastructure/ssh.store';
import { StorageStore } from './infrastructure/storage.store';
import { UpdateRunStore } from './infrastructure/update-run.store';
import { SystemEvents } from './system.events';

/** Domain "system": the Pi's health, power, storage, network and containers. */
@Module({
  controllers: [SystemController, PackageController, BackupController, ConsoleController, SshController, StorageController, DriveController, OutpostNameController],
  providers: [CollectorService, DriveService, HistoryService, InternetService, UpdateService, PackageService, BackupService, ConsoleStore, SshStore, StorageStore, UpdateRunStore, SystemEvents],
  exports: [CollectorService, InternetService, UpdateService, HistoryService, StorageStore],
})
export class SystemModule {}
