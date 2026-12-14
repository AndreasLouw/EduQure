export class RepoError extends Error {
	constructor(message?: string) {
		super(message);
		this.name = 'RepoError';
	}
}

export class NotFoundError extends RepoError {
	constructor(message?: string) {
		super(message);
		this.name = 'NotFoundError';
	}
}

/** The tag is held by another learner; `holderId` lets the route offer a move. */
export class TagInUseError extends RepoError {
	constructor(readonly holderId: string) {
		super('That tag belongs to another learner.');
		this.name = 'TagInUseError';
	}
}
