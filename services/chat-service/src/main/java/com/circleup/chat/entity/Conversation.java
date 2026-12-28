package com.circleup.chat.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "conversations")
public class Conversation {

	@Id
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@Enumerated(EnumType.STRING)
	@Column(name = "type", nullable = false, length = 20)
	private ConversationType type;

	@Column(name = "group_id")
	private UUID groupId;

	@Column(name = "direct_user_a")
	private UUID directUserA;

	@Column(name = "direct_user_b")
	private UUID directUserB;

	@Column(name = "created_by", nullable = false, updatable = false)
	private UUID createdBy;

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt;

	protected Conversation() {}

	public static Conversation createDirect(UUID id, UUID userA, UUID userB, UUID createdBy, Instant now) {
		Conversation c = new Conversation();
		UUID first = userA.toString().compareTo(userB.toString()) < 0 ? userA : userB;
		UUID second = userA.toString().compareTo(userB.toString()) < 0 ? userB : userA;
		c.id = id;
		c.type = ConversationType.DIRECT;
		c.directUserA = first;
		c.directUserB = second;
		c.createdBy = createdBy;
		c.createdAt = now;
		c.updatedAt = now;
		return c;
	}

	public static Conversation createGroup(UUID id, UUID groupId, UUID createdBy, Instant now) {
		Conversation c = new Conversation();
		c.id = id;
		c.type = ConversationType.GROUP;
		c.groupId = groupId;
		c.createdBy = createdBy;
		c.createdAt = now;
		c.updatedAt = now;
		return c;
	}

	public void touch(Instant now) {
		this.updatedAt = now;
	}

	public UUID getId() { return id; }
	public ConversationType getType() { return type; }
	public UUID getGroupId() { return groupId; }
	public UUID getDirectUserA() { return directUserA; }
	public UUID getDirectUserB() { return directUserB; }
	public UUID getCreatedBy() { return createdBy; }
	public Instant getCreatedAt() { return createdAt; }
	public Instant getUpdatedAt() { return updatedAt; }
}
