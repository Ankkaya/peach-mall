import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryLedgerService } from './inventory-ledger.service';
import { ProcurementService } from './procurement.service';

@Module({ controllers: [InventoryController], providers: [InventoryLedgerService, ProcurementService], exports: [InventoryLedgerService] })
export class InventoryModule {}
