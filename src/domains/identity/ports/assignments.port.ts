import { EntityManager } from 'typeorm';

/**
 * What the Identity needs from the assignments of users and teams to websites,
 * implemented by Allocations. Every method takes the manager of the ongoing transaction.
 */
export interface AssignmentsPort {
  /** Removes the assignments of the user and detaches the websites left without anyone. */
  removeUserAssignments(manager: EntityManager, userId: number): Promise<void>;

  /** Who and what the team has. Read it before the team is deleted. */
  teamAssignments(
    manager: EntityManager,
    teamId: number,
  ): Promise<{ userIds: number[]; websiteIds: number[] }>;

  /** Call it after the team was deleted: the cascade already removed its websites. */
  afterTeamDeleted(manager: EntityManager, websiteIds: number[]): Promise<void>;
}

export const AssignmentsPort = Symbol('AssignmentsPort');
