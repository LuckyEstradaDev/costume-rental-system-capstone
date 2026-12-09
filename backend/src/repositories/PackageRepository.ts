import type {IPackage} from "../interfaces/IPackage.js";
import PackageModel from "../models/PackageModel.js";
import {OutfitModel} from "../models/OutfitModel.js";
import type {OutfitBranch} from "../interfaces/IOutfit.js";
import {entityIdentifierFilter} from "../utils/entityIdentifier.js";

export class PackageRepository {
  async countOutfitsInBranch(ids: string[], branch: OutfitBranch) {
    return OutfitModel.countDocuments({_id: {$in: ids}, branch});
  }

  async createPackage(data: IPackage) {
    return await PackageModel.create(data);
  }

  async getAllPackages() {
    return await PackageModel.find().sort({createdAt: -1});
  }

  async getPackageById(id: string) {
    return await PackageModel.findOne(entityIdentifierFilter(id));
  }

  async updatePackage(id: string, updateData: Partial<IPackage>) {
    return await PackageModel.findByIdAndUpdate(id, updateData, {
      new: true,
      runValidators: true,
    });
  }

  async deletePackage(id: string) {
    return await PackageModel.findByIdAndDelete(id);
  }
}
