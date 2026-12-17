import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AssignmentsPort } from 'src/domains/identity/ports/assignments.port';
import { TeamMembers } from '../team-members/team-members.entity';
import { TeamWebsites } from '../team-websites/team-websites.entity';
import { UserWebsite } from '../user-websites/user-websites.entity';
import { detachOrphanWebsitesFromMonitorContext } from '../website-monitor-context.sync';

/** Implements the port of the Identity with the assignments tables of Allocations. */
@Injectable()
export class AssignmentsAdapter implements AssignmentsPort {
  async removeUserAssignments(manager: EntityManager, userId: number): Promise<void> {
    const assignments = await manager.find(UserWebsite, {
      where: { userId },
      select: ['websiteId'],
    });

    await manager.delete(UserWebsite, { userId });
    await manager.delete(TeamMembers, { userId });

    // Websites (and their pages) with no user nor team left leave the MONITOR context
    await detachOrphanWebsitesFromMonitorContext(
      manager,
      assignments.map((a) => a.websiteId),
    );
  }

  async teamAssignments(
    manager: EntityManager,
    teamId: number,
  ): Promise<{ userIds: number[]; websiteIds: number[] }> {
    const members = await manager.find(TeamMembers, { where: { teamId }, select: ['userId'] });
    const websites = await manager.find(TeamWebsites, { where: { teamId }, select: ['websiteId'] });
    return {
      userIds: members.map((m) => m.userId),
      websiteIds: websites.map((w) => w.websiteId),
    };
  }

  async afterTeamDeleted(manager: EntityManager, websiteIds: number[]): Promise<void> {
    await detachOrphanWebsitesFromMonitorContext(manager, websiteIds);
  }
}
