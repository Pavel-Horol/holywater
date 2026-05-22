import { JwtService } from '@nestjs/jwt';
import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { UserService } from '../user/user.service';
import * as bcrypt from 'bcrypt';
import * as uuid from 'uuid';
import { CreateUserInput } from '../user/dto/create-user.input';
import { User } from '../user/entities/user.entity';
import { Role } from '../../common/enums/userRole.enum';

export interface JwtPayload {
  userId: string;
  role: Role;
  sub: string;
  iat: number;
  exp: number;
  jti: string;
}

@Injectable()
export class AuthService {
  constructor(
    private jwtService: JwtService,
    private userService: UserService,
  ) {}

  async login(email: string, password: string) {
    const user = await this.userService.findOne({
      where: { email, status: true },
      select: ['password', 'email', 'status', 'role', 'id'],
    });

    if (!user) {
      throw new NotFoundException('User is not found');
    }

    const validatePassword = await this.validatePassword(
      password,
      user.password,
    );

    if (!validatePassword) {
      throw new UnauthorizedException('Login was not Successful');
    }

    const payload = {
      userId: user.id,
      role: user.role,
      sub: user.email,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + Number(process.env.JWT_EXPIRE_IN),
      jti: uuid.v4(),
    };

    const refresh = this.jwtService.sign({
      ...payload,
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
    });
    await this.userService.update({ ...user, token: refresh });
    const access = this.jwtService.sign(payload);
    return { access: access, session: refresh };
  }

  async register(
    input: CreateUserInput,
  ): Promise<{ access: string; session: string }> {
    const user = await this.userService.createUser(input);

    const payload = {
      userId: user.id,
      role: user.role,
      sub: user.email,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + Number(process.env.JWT_EXPIRE_IN),
      jti: uuid.v4(),
    };

    const refresh = this.jwtService.sign({
      ...payload,
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
    });
    await this.userService.update({ ...user, token: refresh });
    const access = this.jwtService.sign(payload);
    return { access, session: refresh };
  }

  async refresh(oldToken: string) {
    let decoded;
    try {
      decoded = await this.jwtService.verify(oldToken);
    } catch (e) {
      throw new UnauthorizedException('Invalid token');
    }

    const user = await this.userService.findOne({
      where: { id: decoded.userId, status: true, token: oldToken },
      select: ['password', 'email', 'status', 'role', 'id'],
    });

    if (!user) {
      throw new NotFoundException('User is not found');
    }

    const payload = {
      userId: user.id,
      role: user.role,
      sub: user.email,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + Number(process.env.JWT_EXPIRE_IN),
      jti: uuid.v4(),
    };

    const refresh = this.jwtService.sign({
      ...payload,
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
    });
    await this.userService.update({ ...user, token: refresh });
    const access = this.jwtService.sign(payload);
    return { access: access, session: refresh };
  }

  async validateUser(payload: JwtPayload): Promise<User | undefined> {
    return await this.userService.findOne({ where: { email: payload.sub } });
  }

  validatePassword(
    password: string,
    storedPasswordHash: string,
  ): Promise<boolean> {
    return bcrypt.compare(password, storedPasswordHash);
  }
}
