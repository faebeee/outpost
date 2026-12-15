import { Module } from '@nestjs/common';
import { LocationModule } from '../location/location.module';
import { MeshController } from './api/mesh.controller';
import { MESH_OPTIONS, MeshService, optionsFromEnv } from './application/mesh.service';
import { MeshEvents } from './mesh.events';
import { MeshStore } from './infrastructure/mesh.store';

/** Domain "mesh": messages over a Meshtastic or MeshCore radio plugged in by USB (MESH_DATA_DIR/mesh.json). */
@Module({
  imports: [LocationModule],
  controllers: [MeshController],
  providers: [{ provide: MeshStore, useFactory: () => new MeshStore() }, { provide: MESH_OPTIONS, useFactory: optionsFromEnv }, MeshService, MeshEvents],
  exports: [MeshService, MeshStore],
})
export class MeshModule {}
